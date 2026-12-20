import type {
  Actor,
  Change,
  ProjectId,
  RunAttempt,
  RunStatus,
  Task,
  TaskId,
} from "@agent-os/domain"
import { DateTime, Duration, Effect, Exit, Layer, Scope, Semaphore } from "effect"
import { ActorScope, Machine } from "effect-machine"
import { DeviceIdentity } from "../../device/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { Scheduler } from "../Scheduler.ts"
import { TaskRunner } from "../TaskRunner.ts"
import {
  AttemptEvent,
  makeAttemptMachine,
  makeProjectRunMachine,
  ProjectRunEvent,
  runPass,
} from "./SchedulerMachines.ts"

export { finalChange, MAX_ATTEMPTS, reasonOf } from "./SchedulerMachines.ts"

export interface SchedulerOptions {
  /** A pass also runs this often with no wake. Default 30 s. */
  readonly interval?: Duration.Input
  /** Run passes by themselves. Default true; tests of single passes (`tick`) turn them off. */
  readonly loops?: boolean
}

const spawnProjectRunActor = (machine: ReturnType<typeof makeProjectRunMachine>) =>
  Machine.spawn(machine)
const spawnAttemptActor = (machine: ReturnType<typeof makeAttemptMachine>) => Machine.spawn(machine)

type ProjectRunActor = Effect.Success<ReturnType<typeof spawnProjectRunActor>>
type AttemptActor = Effect.Success<ReturnType<typeof spawnAttemptActor>>

interface InFlight {
  readonly project: ProjectId
  readonly attempt: RunAttempt
  readonly actor: AttemptActor
}

/**
 * `Scheduler` (docs/plans/task-execution.md, D1, D6, D7): a thin wrapper around the state
 * machines of `SchedulerMachines.ts`, which hold the logic. It keeps one project run actor per
 * project (each project of `ProjectRegistry`, and a new one at its first `wake`) and one attempt
 * actor per attempt in flight, sends them events, and gives them the device: the store, the
 * settings and `TaskRunner`. Passes run one at a time over all projects. Pause state is in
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

      const applyChange = (project: ProjectId) => (change: Change) =>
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
            const projectRunActor = yield* spawnProjectRunActor(
              makeProjectRunMachine({
                runPass: tick(project),
                interval,
                stopAttempts: stopAttempts(project),
                passesRunByThemselves: options.loops !== false,
              }),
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

      const projectRunState = (project: ProjectId) =>
        Effect.flatMap(projectRunActorOf(project), (projectRunActor) => projectRunActor.snapshot)

      const stopAttempts = (project: ProjectId) =>
        Effect.suspend(() =>
          Effect.forEach(inFlightOf(project), (entry) => entry.actor.send(AttemptEvent.Stop), {
            discard: true,
          }),
        )

      const status = (project: ProjectId) =>
        Effect.gen(function* () {
          const state = yield* projectRunState(project)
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

      /** Its output; a daemon stop (interrupt) sends it a stop first, so the task is released. */
      const waitForAttemptOutput = (attemptActor: AttemptActor) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(Effect.interruptible(attemptActor.awaitOutput))
          if (Exit.isSuccess(exit)) return exit.value
          yield* attemptActor.call(AttemptEvent.Stop)
          return yield* Effect.orElseSucceed(attemptActor.awaitOutput, () => true)
        })

      const startAttempt = (project: ProjectId, task: Task) =>
        Effect.gen(function* () {
          const attemptActor = yield* spawnAttemptActor(
            makeAttemptMachine({
              task,
              runAttempt: runner.run(project, task),
              applyChange: applyChange(project),
              pauseProject: (reason) =>
                sendToProject(project, ProjectRunEvent.DeviceProblem({ reason })),
            }),
          ).pipe(Effect.provideService(ActorScope, scope))
          inFlight.set(task.id, {
            project,
            attempt: { task: task.id, attempt: task.attempts, since: yield* DateTime.now },
            actor: attemptActor,
          })
          yield* attemptActor.start
          // Forked uninterruptible, so a daemon stop still releases the task.
          yield* Effect.forkIn(
            waitForAttemptOutput(attemptActor).pipe(
              Effect.flatMap((startNextPassNow) =>
                Effect.suspend(() => {
                  inFlight.delete(task.id)
                  return sendToProject(project, ProjectRunEvent.AttemptEnded({ startNextPassNow }))
                }),
              ),
            ),
            scope,
            { uninterruptible: true },
          )
        })

      const tick = (project: ProjectId): Effect.Effect<number> =>
        onePassAtATime.withPermits(1)(
          Effect.gen(function* () {
            if ((yield* projectRunState(project))._tag === "Paused") return 0
            const settingsNow = yield* Effect.orDie(settings.get)
            return yield* runPass({
              expireStaleClaims: store.expireStale(project),
              readyTasks: store.readyTasks(project),
              freeAttemptSlots: Effect.sync(
                () => settingsNow["execution.parallel"] - inFlight.size,
              ),
              claim: (task) =>
                Effect.option(
                  store.claim(
                    project,
                    task.id,
                    Duration.seconds(settingsNow["execution.leaseSeconds"]),
                  ),
                ),
              startAttempt: (task) => startAttempt(project, task),
            })
          }),
        )

      for (const known of yield* Effect.orElseSucceed(registry.list, () => [])) {
        yield* projectRunActorOf(known.record.id)
      }

      return Scheduler.of({
        wake: (project) => sendToProject(project, ProjectRunEvent.Wake),
        pause: (project, reason) =>
          Effect.andThen(
            sendToProject(project, ProjectRunEvent.Pause({ reason })),
            status(project),
          ),
        resume: (project) =>
          Effect.andThen(sendToProject(project, ProjectRunEvent.Resume), status(project)),
        status,
        tick,
      })
    }),
  )

/** `Scheduler` with a pass every 30 s. */
export const SchedulerLive = makeSchedulerLive()
