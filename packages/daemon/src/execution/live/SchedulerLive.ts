import type {
  Actor,
  Change,
  ProjectId,
  RunAttempt,
  RunStatus,
  Task,
  TaskId,
} from "@agent-os/domain"
import { DateTime, Duration, Effect, Exit, Layer, Option, Scope, Semaphore } from "effect"
import { ActorScope, Machine } from "effect-machine"
import { DeviceIdentity } from "../../device/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { Scheduler } from "../Scheduler.ts"
import { type AttemptOutcome, TaskRunner } from "../TaskRunner.ts"
import {
  type AttemptEnd,
  AttemptEvent,
  AttemptState,
  makeAttemptMachine,
  makeProjectRunMachine,
  ProjectRunEvent,
} from "./SchedulerMachines.ts"

export { MAX_ATTEMPTS, reasonOf } from "./SchedulerMachines.ts"

/** The final change for an attempt that ran to its end. */
export const finalChange = (task: TaskId, outcome: AttemptOutcome): Change => {
  switch (outcome._tag) {
    case "Verified":
      return { type: "task.verified", payload: { task } }
    case "NoChange":
      return {
        type: "task.done",
        payload: { task, result: { kind: "no-change", note: outcome.reason } },
      }
    case "Failed":
      return { type: "task.failed", payload: { task, note: outcome.reason } }
    case "Conflict":
      return {
        type: "task.failed",
        payload: {
          task,
          note: `wrote paths that a task in flight holds: ${outcome.paths.join(", ")}`,
        },
      }
  }
}

export interface SchedulerOptions {
  /** A pass also runs this often with no wake. Default 30 s. */
  readonly interval?: Duration.Input
  /** Run passes by themselves. Default true; tests of single passes (`tick`) turn them off. */
  readonly loops?: boolean
}

type ProjectRunActor = Effect.Success<ReturnType<typeof spawnProjectRunActor>>
type AttemptActor = Effect.Success<ReturnType<typeof spawnAttemptActor>>

const spawnProjectRunActor = (machine: ReturnType<typeof makeProjectRunMachine>) =>
  Machine.spawn(machine)

const spawnAttemptActor = (machine: ReturnType<typeof makeAttemptMachine>) => Machine.spawn(machine)

interface InFlight {
  readonly project: ProjectId
  readonly attempt: RunAttempt
  readonly actor: AttemptActor
}

/**
 * `Scheduler` (docs/plans/task-execution.md, D1, D6, D7) with two state machines
 * (`SchedulerMachines.ts`). Each project of `ProjectRegistry`, and each new project at its first
 * `wake`, gets a project run machine: it runs a pass on start, on `wake`, and every `interval`,
 * and none while paused. A pass (one at a time over all projects): `expireStale`, then
 * `readyTasks` (R1 to R5) and `claim` while fewer than `execution.parallel` attempts run on this
 * device. Each claim starts an attempt machine around `TaskRunner.run`; how it ends decides the
 * change to apply (`settleAttempt`). An attempt that ran to its end, or was stopped, starts the
 * next pass at once; after an error the next pass waits for the interval. Pause state is in
 * memory: a daemon restart resumes.
 */
export const makeSchedulerLive = (options: SchedulerOptions = {}) =>
  Layer.effect(
    Scheduler,
    Effect.gen(function* () {
      const store = yield* ProjectStateStore
      const runner = yield* TaskRunner
      const settings = yield* Settings
      const registry = yield* ProjectRegistry
      const actor: Actor = { kind: "daemon", id: (yield* DeviceIdentity).deviceId }
      const scope = yield* Scope.Scope
      const interval = options.interval ?? Duration.seconds(30)
      const onePassAtATime = yield* Semaphore.make(1)
      const oneNewProjectAtATime = yield* Semaphore.make(1)
      const projectRunActors = new Map<ProjectId, ProjectRunActor>()
      const inFlight = new Map<TaskId, InFlight>()

      const applyChange = (project: ProjectId, change: Change) =>
        store
          .apply(project, change, actor)
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning(`scheduler: ${change.type} not applied`, error),
            ),
          )

      const inFlightOf = (project: ProjectId) =>
        [...inFlight.values()].filter((entry) => entry.project === project)

      const projectRunActorOf = (project: ProjectId) =>
        oneNewProjectAtATime.withPermits(1)(
          Effect.gen(function* () {
            const known = projectRunActors.get(project)
            if (known !== undefined) return known
            const automaticPasses =
              options.loops === false
                ? undefined
                : { runPass: Effect.asVoid(tick(project)), interval }
            const projectRunActor = yield* spawnProjectRunActor(
              makeProjectRunMachine(automaticPasses),
            ).pipe(Effect.provideService(ActorScope, scope))
            projectRunActors.set(project, projectRunActor)
            yield* projectRunActor.start
            return projectRunActor
          }),
        )

      const sendToProject = (project: ProjectId, event: typeof ProjectRunEvent.Type) =>
        Effect.flatMap(projectRunActorOf(project), (projectRunActor) =>
          Effect.asVoid(projectRunActor.call(event)),
        )

      const isPaused = (project: ProjectId) =>
        Effect.map(
          Effect.flatMap(projectRunActorOf(project), (projectRunActor) => projectRunActor.snapshot),
          (state) => state._tag === "Paused",
        )

      const status = (project: ProjectId) =>
        Effect.gen(function* () {
          const state = yield* (yield* projectRunActorOf(project)).snapshot
          const parallel = yield* Effect.orElseSucceed(
            Effect.map(settings.get, (current) => current["execution.parallel"]),
            () => 0,
          )
          return {
            paused: state._tag === "Paused",
            ...(state._tag === "Paused" ? { reason: state.reason } : {}),
            parallel,
            inFlight: inFlightOf(project).map((entry) => entry.attempt),
          } satisfies RunStatus
        })

      /** Applies how an attempt ended. Gives `true` when the next pass can start at once. */
      const settleAttempt = (project: ProjectId, task: Task, end: AttemptEnd) =>
        Effect.gen(function* () {
          switch (end._tag) {
            case "Ended":
              yield* applyChange(project, end.change)
              return true
            case "Stopped":
              yield* applyChange(project, {
                type: "task.released",
                payload: { task: task.id, note: "stopped" },
              })
              return true
            case "ClaimLost":
              return true
            case "RetryLater":
              yield* applyChange(project, {
                type: "task.released",
                payload: { task: task.id, note: end.note },
              })
              return false
            case "GaveUp":
              yield* applyChange(project, {
                type: "task.failed",
                payload: { task: task.id, note: end.note },
              })
              return false
            case "DeviceProblem":
              yield* sendToProject(project, ProjectRunEvent.Pause({ reason: end.note }))
              yield* applyChange(project, {
                type: "task.released",
                payload: { task: task.id, note: end.note },
              })
              return false
          }
        })

      /** The attempt's end; an interrupt (daemon stop) stops the attempt first. */
      const waitForAttemptEnd = (attemptActor: AttemptActor) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(Effect.interruptible(attemptActor.awaitOutput))
          if (Exit.isSuccess(exit)) return exit.value
          yield* attemptActor.stop
          return AttemptState.Stopped as AttemptEnd
        })

      const startAttempt = (project: ProjectId, task: Task) =>
        Effect.gen(function* () {
          const attemptActor = yield* spawnAttemptActor(
            makeAttemptMachine({
              attempt: task.attempts,
              runAttempt: Effect.map(runner.run(project, task), (outcome) =>
                finalChange(task.id, outcome),
              ),
            }),
          ).pipe(Effect.provideService(ActorScope, scope))
          inFlight.set(task.id, {
            project,
            attempt: { task: task.id, attempt: task.attempts, since: yield* DateTime.now },
            actor: attemptActor,
          })
          yield* attemptActor.start
          // Forked uninterruptible, so a daemon stop still settles (releases) the task.
          yield* Effect.forkIn(
            waitForAttemptEnd(attemptActor).pipe(
              Effect.flatMap((end) => settleAttempt(project, task, end)),
              Effect.onExit((exit) =>
                Effect.suspend(() => {
                  inFlight.delete(task.id)
                  const startNextPassNow = Exit.isSuccess(exit) && exit.value
                  return startNextPassNow ? wake(project) : Effect.void
                }),
              ),
            ),
            scope,
            { uninterruptible: true },
          )
        })

      const claimAndStartReadyTasks = (project: ProjectId) =>
        Effect.gen(function* () {
          const settingsNow = yield* settings.get
          const lease = Duration.seconds(settingsNow["execution.leaseSeconds"])
          let startedCount = 0
          for (const task of yield* store.readyTasks(project)) {
            if (inFlight.size >= settingsNow["execution.parallel"]) break
            const claimed = yield* Effect.option(store.claim(project, task.id, lease))
            if (Option.isNone(claimed)) continue
            yield* startAttempt(project, claimed.value)
            startedCount += 1
          }
          return startedCount
        })

      // Uninterruptible: a pause during a pass must not leave a claimed task with no attempt.
      const tick = (project: ProjectId): Effect.Effect<number> =>
        onePassAtATime
          .withPermits(1)(
            Effect.gen(function* () {
              if (yield* isPaused(project)) return 0
              yield* store.expireStale(project)
              return yield* claimAndStartReadyTasks(project)
            }),
          )
          .pipe(
            Effect.catch((error) =>
              Effect.as(Effect.logWarning("scheduler: a pass failed", error), 0),
            ),
            Effect.uninterruptible,
          )

      const wake = (project: ProjectId) => sendToProject(project, ProjectRunEvent.Wake)

      for (const known of yield* Effect.orElseSucceed(registry.list, () => [])) {
        yield* projectRunActorOf(known.record.id)
      }

      return Scheduler.of({
        wake,
        pause: (project, reason) =>
          Effect.gen(function* () {
            yield* sendToProject(project, ProjectRunEvent.Pause({ reason }))
            yield* Effect.forEach(
              inFlightOf(project),
              (entry) => entry.actor.send(AttemptEvent.Stop),
              { discard: true },
            )
            return yield* status(project)
          }),
        resume: (project) =>
          Effect.gen(function* () {
            yield* sendToProject(project, ProjectRunEvent.Resume)
            return yield* status(project)
          }),
        status,
        tick,
      })
    }),
  )

/** `Scheduler` with a pass every 30 s. */
export const SchedulerLive = makeSchedulerLive()
