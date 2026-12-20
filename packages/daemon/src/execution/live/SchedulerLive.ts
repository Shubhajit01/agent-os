import type {
  Actor,
  Change,
  ProjectId,
  RunAttempt,
  RunStatus,
  Task,
  TaskId,
} from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import {
  Cause,
  DateTime,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Queue,
  Scope,
  Semaphore,
} from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { ProjectRegistry } from "../../project/index.ts"
import { Settings } from "../../settings/index.ts"
import { ProjectStateStore } from "../../state/index.ts"
import { Scheduler } from "../Scheduler.ts"
import { type AttemptOutcome, TaskRunner } from "../TaskRunner.ts"

/** D7: an attempt that ends with an error is released; at this attempt it fails instead. */
export const MAX_ATTEMPTS = 3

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

/**
 * Errors where the agent failed during the attempt: another attempt may work, so the task is
 * released and counts toward `MAX_ATTEMPTS`. Any other error is of the device, not of the task
 * (no agent or sign-in, forge down, git, disk, a defect): a retry fails the same way and would
 * fail a good task in a second. So the project pauses with the reason, the task is released and
 * never failed for it, and the user resumes after the fix.
 */
const RETRIED = new Set(["AgentProtocolError", "AgentStartError"])

const tagOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : ""

/** An attempt's error in words, for the task's note and the pause reason: its tag and text. */
export const reasonOf = (error: unknown): string => {
  if (typeof error !== "object" || error === null || !("_tag" in error)) return String(error)
  const tag = String(error._tag)
  const text = describeError(error as TaggedFailure, "named")
  return text === tag ? tag : `${tag}: ${text}`
}

export interface SchedulerOptions {
  /** A pass also runs this often with no wake. Default 30 s. */
  readonly interval?: Duration.Input
  /** Run the loops. Default true; tests of single passes (`tick`) turn them off. */
  readonly loops?: boolean
}

interface ProjectRunState {
  paused: boolean
  reason: string | undefined
  readonly wake: Queue.Queue<void>
}

interface InFlight {
  readonly project: ProjectId
  readonly attempt: RunAttempt
  fiber: Fiber.Fiber<unknown> | undefined
}

/**
 * `Scheduler` (docs/plans/task-execution.md, D1, D6, D7). The Layer starts one loop per project
 * of `ProjectRegistry` when it is built, and one at the first `wake` of a new project. A loop
 * runs a pass on start, on `wake`, and every `interval`. A pass (one at a time over all
 * projects): `expireStale`, then `readyTasks` (R1 to R5) and `claim` while fewer than
 * `execution.parallel` attempts run on this device. Each claim forks a `TaskRunner` attempt in the
 * Layer's scope. When it ends, the scheduler applies the final change (`finalChange`) and runs
 * the next pass. After an agent error (`RETRIED`) it releases the task (fails it at attempt
 * `MAX_ATTEMPTS`); after any other error it releases the task and pauses the project. After an
 * error the next pass waits for the interval. An interrupted attempt (pause, daemon stop) is
 * released at once. Pause state is in memory: a daemon restart resumes.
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
      const runStates = new Map<ProjectId, ProjectRunState>()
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

      const runStateOf = (project: ProjectId) =>
        Effect.gen(function* () {
          const known = runStates.get(project)
          if (known !== undefined) return known
          const runState: ProjectRunState = {
            paused: false,
            reason: undefined,
            wake: yield* Queue.sliding<void>(1),
          }
          runStates.set(project, runState)
          if (options.loops !== false)
            yield* Effect.forkIn(runPassesForever(project, runState), scope)
          return runState
        })

      const pauseProject = (project: ProjectId, reason: string) =>
        Effect.gen(function* () {
          const runState = yield* runStateOf(project)
          runState.paused = true
          runState.reason = reason
        })

      const status = (project: ProjectId) =>
        Effect.gen(function* () {
          const runState = runStates.get(project)
          const parallel = yield* Effect.orElseSucceed(
            Effect.map(settings.get, (current) => current["execution.parallel"]),
            () => 0,
          )
          return {
            paused: runState?.paused ?? false,
            ...(runState?.reason === undefined ? {} : { reason: runState.reason }),
            parallel,
            inFlight: inFlightOf(project).map((entry) => entry.attempt),
          } satisfies RunStatus
        })

      /** After an attempt error: release the task, or fail it; a device error pauses the project. */
      const releaseOrFailAfterError = (project: ProjectId, task: Task, error: unknown) =>
        Effect.gen(function* () {
          const reason = reasonOf(error)
          const isAgentError = RETRIED.has(tagOf(error))
          if (!isAgentError) yield* pauseProject(project, reason)
          yield* applyChange(
            project,
            isAgentError && task.attempts >= MAX_ATTEMPTS
              ? {
                  type: "task.failed",
                  payload: { task: task.id, note: `attempt ${task.attempts}: ${reason}` },
                }
              : { type: "task.released", payload: { task: task.id, note: reason } },
          )
        })

      /**
       * The end of an attempt. Gives `true` when the next pass can start at once; after an
       * error it waits for the interval, so a retry is not at once.
       */
      const settleAttempt = (
        project: ProjectId,
        task: Task,
        exit: Exit.Exit<AttemptOutcome, unknown>,
      ) =>
        Effect.gen(function* () {
          if (Exit.isSuccess(exit)) {
            yield* applyChange(project, finalChange(task.id, exit.value))
            return true
          }
          if (Cause.hasInterruptsOnly(exit.cause)) {
            yield* applyChange(project, {
              type: "task.released",
              payload: { task: task.id, note: "stopped" },
            })
            return true
          }
          const error = Cause.squash(exit.cause)
          if (tagOf(error) === "ClaimLost") return true
          yield* releaseOrFailAfterError(project, task, error)
          return false
        })

      const startAttempt = (project: ProjectId, task: Task) =>
        Effect.gen(function* () {
          const entry: InFlight = {
            project,
            attempt: { task: task.id, attempt: task.attempts, since: yield* DateTime.now },
            fiber: undefined,
          }
          inFlight.set(task.id, entry)
          // Starts uninterruptible, so an interrupt before the run still settles (releases) the
          // task; only the run itself is interruptible.
          entry.fiber = yield* Effect.forkIn(
            Effect.exit(Effect.interruptible(runner.run(project, task))).pipe(
              Effect.flatMap((exit) => settleAttempt(project, task, exit)),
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

      const tick = (project: ProjectId) =>
        onePassAtATime
          .withPermits(1)(
            Effect.gen(function* () {
              if ((yield* runStateOf(project)).paused) return 0
              yield* store.expireStale(project)
              return yield* claimAndStartReadyTasks(project)
            }),
          )
          .pipe(
            Effect.catch((error) =>
              Effect.as(Effect.logWarning("scheduler: a pass failed", error), 0),
            ),
          )

      const runPassesForever = (
        project: ProjectId,
        runState: ProjectRunState,
      ): Effect.Effect<never> =>
        Effect.forever(
          Effect.andThen(tick(project), Effect.timeoutOption(Queue.take(runState.wake), interval)),
        )

      const wake = (project: ProjectId) =>
        Effect.flatMap(runStateOf(project), (runState) =>
          Effect.asVoid(Queue.offer(runState.wake, undefined)),
        )

      for (const known of yield* Effect.orElseSucceed(registry.list, () => [])) {
        yield* runStateOf(known.record.id)
      }

      return Scheduler.of({
        wake,
        pause: (project, reason) =>
          Effect.gen(function* () {
            yield* pauseProject(project, reason)
            const attemptFibers = inFlightOf(project).flatMap((entry) =>
              entry.fiber === undefined ? [] : [entry.fiber],
            )
            yield* Effect.forEach(attemptFibers, Fiber.interrupt, { discard: true })
            return yield* status(project)
          }),
        resume: (project) =>
          Effect.gen(function* () {
            const runState = yield* runStateOf(project)
            runState.paused = false
            runState.reason = undefined
            yield* wake(project)
            return yield* status(project)
          }),
        status,
        tick,
      })
    }),
  )

/** `Scheduler` with a pass every 30 s. */
export const SchedulerLive = makeSchedulerLive()
