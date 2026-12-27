import type {
  AttemptInFlight,
  Change,
  PauseReason,
  ProjectId,
  Task,
  TaskId,
} from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import { Effect, Exit, Option } from "effect"
import { AgentUsageLimitReached } from "../../agent/index.ts"
import type { AttemptOutcome } from "../TaskRunner.ts"

/** D7: the task fails when this many attempts failed with an error of the agent. */
export const MAX_FAILED_ATTEMPTS = 3

/**
 * Errors where the agent failed during the attempt: another attempt may work, so the task is
 * planned again and the attempt counts toward `MAX_FAILED_ATTEMPTS`. Any other error is of the device, not of the task
 * (no agent or sign-in, forge down, git, disk, a defect): a retry fails the same way and would
 * fail a good task in a second. So the project pauses with the reason, the task is released and
 * never failed for it, and the user resumes after the fix. A reached usage limit is neither: it ends
 * by itself (`UsageLimitWait`).
 */
const AGENT_ERRORS = new Set(["AgentProtocolError", "AgentStartError"])

const tagOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : ""

/** An attempt's error in words, for the task's note: its tag and text. */
export const reasonOf = (error: unknown): string => {
  if (typeof error !== "object" || error === null || !("_tag" in error)) return String(error)
  const tag = String(error._tag)
  const text = describeError(error as TaggedFailure, "named")
  return text === tag ? tag : `${tag}: ${text}`
}

/** An error of the device as the pause reason: its tag as the code (`Defect` with none), and its text. */
export const pausedByErrorOf = (error: unknown, task?: TaskId): PauseReason => ({
  _tag: "PausedByError",
  errorCode: tagOf(error) || "Defect",
  message:
    typeof error === "object" && error !== null && "_tag" in error
      ? describeError(error as TaggedFailure, "named")
      : String(error),
  ...(task === undefined ? {} : { task }),
})

/** The final change for an attempt that ran to its end. */
export const finalChange = (task: TaskId, outcome: AttemptOutcome): Change => {
  switch (outcome._tag) {
    case "Verified":
      return { type: "task.verified", payload: { task, pullRequest: outcome.pullRequest } }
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

const releaseChange = (task: TaskId, note: string): Change => ({
  type: "task.released",
  payload: { task, note },
})

/** What the scheduler does when an attempt ends. */
export interface AttemptEnding {
  /** The change to apply; none when the claim is already gone. */
  readonly change: Change | undefined
  /** Start ready tasks now; after an error the retry waits for the next round. */
  readonly startReadyTasksNow: boolean
  /** An error of the device: the project pauses with this reason before the change. */
  readonly pauseReason?: PauseReason
  /** The agent refused the work: no task starts until the limit resets. */
  readonly usageLimitReached?: AgentUsageLimitReached
}

export const endingAfterOutcome = (task: Task, outcome: AttemptOutcome): AttemptEnding => ({
  change: finalChange(task.id, outcome),
  startReadyTasksNow: true,
})

/** A pause or a daemon stop interrupted the attempt. */
export const endingAfterStop = (task: Task): AttemptEnding => ({
  change: releaseChange(task.id, "stopped"),
  startReadyTasksNow: true,
})

export const endingAfterError = (task: Task, error: unknown): AttemptEnding => {
  if (tagOf(error) === "ClaimLost") return { change: undefined, startReadyTasksNow: true }
  const note = reasonOf(error)
  if (error instanceof AgentUsageLimitReached) {
    return {
      change: releaseChange(task.id, note),
      startReadyTasksNow: false,
      usageLimitReached: error,
    }
  }
  if (!AGENT_ERRORS.has(tagOf(error))) {
    return {
      change: releaseChange(task.id, note),
      startReadyTasksNow: false,
      pauseReason: pausedByErrorOf(error, task.id),
    }
  }
  if (task.failedAttempts + 1 >= MAX_FAILED_ATTEMPTS) {
    return {
      change: {
        type: "task.failed",
        payload: { task: task.id, note: `attempt ${task.attempts}: ${note}` },
      },
      startReadyTasksNow: false,
    }
  }
  return {
    change: { type: "task.attempt.failed", payload: { task: task.id, note } },
    startReadyTasksNow: false,
  }
}

/** What an attempt in the background needs from the device. */
export interface AttemptSteps {
  readonly runAttempt: (task: Task) => Effect.Effect<AttemptOutcome, unknown>
  readonly applyChange: (change: Change) => Effect.Effect<void>
  /** Called after the change: forgets the attempt in flight. */
  readonly forgetAttempt: (task: TaskId) => Effect.Effect<void>
  /** Sends `DeviceProblem` to the project's machine. */
  readonly pauseProject: (reason: PauseReason) => Effect.Effect<void>
  readonly waitUntilUsageLimitResets: (reached: AgentUsageLimitReached) => Effect.Effect<void>
  /** Sends `Wake` to the project's machine. */
  readonly wakeProject: Effect.Effect<void>
}

const applyEnding = (steps: AttemptSteps, task: Task, ending: AttemptEnding) =>
  Effect.gen(function* () {
    if (ending.pauseReason !== undefined) yield* steps.pauseProject(ending.pauseReason)
    if (ending.usageLimitReached !== undefined) {
      yield* steps.waitUntilUsageLimitResets(ending.usageLimitReached)
    }
    if (ending.change !== undefined) yield* steps.applyChange(ending.change)
    yield* steps.forgetAttempt(task.id)
    if (ending.startReadyTasksNow) yield* steps.wakeProject
  })

const endingOf = (task: Task, attempt: Exit.Exit<AttemptOutcome, unknown>): AttemptEnding => {
  if (Exit.isSuccess(attempt)) return endingAfterOutcome(task, attempt.value)
  if (Exit.hasInterrupts(attempt)) return endingAfterStop(task)
  const error = Exit.findErrorOption(attempt)
  return endingAfterError(task, Option.isSome(error) ? error.value : "the attempt stopped")
}

/** The full cause goes to the log; the change for the ending keeps only its text. */
const logAttemptError = (task: Task, attempt: Exit.Exit<AttemptOutcome, unknown>) =>
  Exit.isFailure(attempt) && !Exit.hasInterrupts(attempt)
    ? Effect.logWarning(`Attempt ${task.attempts} of task ${task.id} stopped`, attempt.cause)
    : Effect.void

/**
 * One attempt of a claimed task, from start to the change for how it ended. It runs as a
 * background fiber. An interrupt (pause, daemon stop) stops only the attempt itself: the task is
 * then released, and the ending is never cut off.
 */
export const runAttemptToItsEnd = (steps: AttemptSteps, task: Task): Effect.Effect<void> =>
  Effect.uninterruptibleMask((interruptible) =>
    Effect.gen(function* () {
      const attempt = yield* Effect.exit(
        interruptible(steps.runAttempt(task).pipe(Effect.catchDefect(Effect.fail))),
      )
      yield* logAttemptError(task, attempt)
      yield* applyEnding(steps, task, endingOf(task, attempt))
    }),
  )

/** The attempts that run on this device, over all projects, for `execution.parallel` and status. */
export class AttemptsInFlight {
  private readonly entries = new Map<
    TaskId,
    { readonly project: ProjectId; readonly attempt: AttemptInFlight }
  >()

  get count(): number {
    return this.entries.size
  }

  of(project: ProjectId): ReadonlyArray<AttemptInFlight> {
    return [...this.entries.values()]
      .filter((entry) => entry.project === project)
      .map((entry) => entry.attempt)
  }

  add(project: ProjectId, attempt: AttemptInFlight): void {
    this.entries.set(attempt.task, { project, attempt })
  }

  forget(task: TaskId): void {
    this.entries.delete(task)
  }
}
