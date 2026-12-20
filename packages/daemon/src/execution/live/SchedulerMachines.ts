import { Change, type Task, type TaskId } from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import { type Duration, Effect, Option, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"
import type { AttemptOutcome } from "../TaskRunner.ts"

/** D7: an attempt that ends with an agent error is released; at this attempt it fails instead. */
export const MAX_ATTEMPTS = 3

/**
 * Errors where the agent failed during the attempt: another attempt may work, so the task is
 * released and counts toward `MAX_ATTEMPTS`. Any other error is of the device, not of the task
 * (no agent or sign-in, forge down, git, disk, a defect): a retry fails the same way and would
 * fail a good task in a second. So the project pauses with the reason, the task is released and
 * never failed for it, and the user resumes after the fix.
 */
const AGENT_ERRORS = new Set(["AgentProtocolError", "AgentStartError"])

const tagOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : ""

/** An attempt's error in words, for the task's note and the pause reason: its tag and text. */
export const reasonOf = (error: unknown): string => {
  if (typeof error !== "object" || error === null || !("_tag" in error)) return String(error)
  const tag = String(error._tag)
  const text = describeError(error as TaggedFailure, "named")
  return text === tag ? tag : `${tag}: ${text}`
}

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

/** What a pass needs from the device; `runPass` puts them in order. */
export interface PassSteps {
  readonly expireStaleClaims: Effect.Effect<void, unknown>
  readonly readyTasks: Effect.Effect<ReadonlyArray<Task>, unknown>
  /** How many more attempts this device can run now (`execution.parallel` less those in flight). */
  readonly freeAttemptSlots: Effect.Effect<number, unknown>
  /** The claimed task, or none when another device or pass was first. */
  readonly claim: (task: Task) => Effect.Effect<Option.Option<Task>, unknown>
  readonly startAttempt: (task: Task) => Effect.Effect<void, unknown>
}

/**
 * One pass: `expireStale`, then claim ready tasks (R1 to R5) and start an attempt for each while
 * this device has a free attempt slot. Gives the count of attempts it started.
 */
export const runPass = (steps: PassSteps): Effect.Effect<number> =>
  Effect.gen(function* () {
    yield* steps.expireStaleClaims
    let startedCount = 0
    for (const task of yield* steps.readyTasks) {
      if ((yield* steps.freeAttemptSlots) <= 0) break
      const claimed = yield* steps.claim(task)
      if (Option.isNone(claimed)) continue
      yield* steps.startAttempt(claimed.value)
      startedCount += 1
    }
    return startedCount
  }).pipe(
    Effect.catch((error) => Effect.as(Effect.logWarning("scheduler: a pass failed", error), 0)),
    // A pause during a pass must not leave a claimed task with no attempt.
    Effect.uninterruptible,
  )

export const ProjectRunState = State({
  Idle: {},
  Passing: { wokenDuringPass: Schema.Boolean },
  Paused: { reason: Schema.String },
})

export const ProjectRunEvent = Event({
  Wake: {},
  IntervalElapsed: {},
  PassEnded: {},
  AttemptEnded: { startNextPassNow: Schema.Boolean },
  /** The user pauses: attempts in flight stop. */
  Pause: { reason: Schema.String },
  /** An attempt hit an error of the device: no new pass; other attempts run on. */
  DeviceProblem: { reason: Schema.String },
  Resume: {},
})

export interface ProjectRunOptions {
  readonly runPass: Effect.Effect<number>
  /** A pass also runs this long after the last one with no wake. */
  readonly interval: Duration.Input
  /** Sends a stop to each attempt in flight of the project. */
  readonly stopAttempts: Effect.Effect<void>
  /** Run passes by themselves. Tests of single passes turn it off and run passes themselves. */
  readonly passesRunByThemselves: boolean
}

function startNextPassNow({ event }: { readonly event: { readonly startNextPassNow: boolean } }) {
  return event.startNextPassNow
}

/**
 * When a project runs its passes. A pass runs on start, on a wake, after an attempt that ran to
 * its end or was stopped, and after the interval with no wake. A wake during a pass runs one more
 * pass after it. A paused project runs no pass until it resumes.
 */
export const makeProjectRunMachine = (options: ProjectRunOptions) => {
  const transitions = Machine.make({
    state: ProjectRunState,
    event: ProjectRunEvent,
    initial: ProjectRunState.Passing({ wokenDuringPass: false }),
  })
    .on(ProjectRunState.Idle, ProjectRunEvent.Wake, () =>
      ProjectRunState.Passing({ wokenDuringPass: false }),
    )
    .on(ProjectRunState.Idle, ProjectRunEvent.IntervalElapsed, () =>
      ProjectRunState.Passing({ wokenDuringPass: false }),
    )
    .when(ProjectRunState.Idle, ProjectRunEvent.AttemptEnded, startNextPassNow, () =>
      ProjectRunState.Passing({ wokenDuringPass: false }),
    )
    .on(ProjectRunState.Passing, ProjectRunEvent.Wake, () =>
      ProjectRunState.Passing({ wokenDuringPass: true }),
    )
    .when(ProjectRunState.Passing, ProjectRunEvent.AttemptEnded, startNextPassNow, () =>
      ProjectRunState.Passing({ wokenDuringPass: true }),
    )
    .reenterWhen(
      ProjectRunState.Passing,
      ProjectRunEvent.PassEnded,
      function wokenDuringPass({ state }) {
        return state.wokenDuringPass
      },
      () => ProjectRunState.Passing({ wokenDuringPass: false }),
    )
    .on(ProjectRunState.Passing, ProjectRunEvent.PassEnded, () => ProjectRunState.Idle)
    .on(
      [ProjectRunState.Idle, ProjectRunState.Passing, ProjectRunState.Paused],
      ProjectRunEvent.Pause,
      ({ event }) =>
        Effect.as(options.stopAttempts, ProjectRunState.Paused({ reason: event.reason })),
    )
    .on(
      [ProjectRunState.Idle, ProjectRunState.Passing, ProjectRunState.Paused],
      ProjectRunEvent.DeviceProblem,
      ({ event }) => ProjectRunState.Paused({ reason: event.reason }),
    )
    .on(ProjectRunState.Paused, ProjectRunEvent.Resume, () =>
      ProjectRunState.Passing({ wokenDuringPass: false }),
    )
  if (!options.passesRunByThemselves) return transitions
  return transitions
    .task(ProjectRunState.Passing, () => options.runPass, {
      onSuccess: () => ProjectRunEvent.PassEnded,
    })
    .timeout(ProjectRunState.Idle, {
      duration: options.interval,
      event: ProjectRunEvent.IntervalElapsed,
    })
}

export const AttemptState = State({
  Running: { attempt: Schema.Int },
  /** The attempt ran to its end and its final change is applied. */
  Ended: {},
  /** A pause or a daemon stop interrupted the attempt; the task is released. */
  Stopped: {},
  /** An agent error before `MAX_ATTEMPTS`; the task is released. */
  RetryLater: {},
  /** An agent error at `MAX_ATTEMPTS`; the task failed. */
  GaveUp: {},
  /** An error of the device; the task is released and the project paused. */
  DeviceProblem: {},
  /** Another device or `expireStale` took the claim; nothing to apply. */
  ClaimLost: {},
})

export const AttemptEvent = Event({
  TurnFinished: { change: Change },
  AgentFailed: { note: Schema.String },
  DeviceFailed: { note: Schema.String },
  ClaimLost: {},
  Stop: {},
})

export interface AttemptOptions {
  /** A task claimed by this device. */
  readonly task: Task
  readonly runAttempt: Effect.Effect<AttemptOutcome, unknown>
  readonly applyChange: (change: Change) => Effect.Effect<void>
  readonly pauseProject: (reason: string) => Effect.Effect<void>
}

const eventForAttemptError = (error: unknown) => {
  if (tagOf(error) === "ClaimLost") return AttemptEvent.ClaimLost
  const note = reasonOf(error)
  return AGENT_ERRORS.has(tagOf(error))
    ? AttemptEvent.AgentFailed({ note })
    : AttemptEvent.DeviceFailed({ note })
}

/**
 * One attempt of a claimed task: it runs the attempt, applies the change for how it ended, and
 * gives `true` as output when the next pass can start at once. After an error the next pass
 * waits for the interval, so a retry is not at once.
 */
export const makeAttemptMachine = (options: AttemptOptions) => {
  const task = options.task.id
  const releaseTask = (note: string) =>
    options.applyChange({ type: "task.released", payload: { task, note } })

  return Machine.make({
    state: AttemptState,
    event: AttemptEvent,
    initial: AttemptState.Running({ attempt: options.task.attempts }),
  })
    .task(
      AttemptState.Running,
      () => options.runAttempt.pipe(Effect.catchDefect((defect) => Effect.fail(defect))),
      {
        onSuccess: (outcome) => AttemptEvent.TurnFinished({ change: finalChange(task, outcome) }),
        onFailure: eventForAttemptError,
      },
    )
    .on(AttemptState.Running, AttemptEvent.TurnFinished, ({ event }) =>
      Effect.as(options.applyChange(event.change), AttemptState.Ended),
    )
    .when(
      AttemptState.Running,
      AttemptEvent.AgentFailed,
      function isLastAttempt({ state }) {
        return state.attempt >= MAX_ATTEMPTS
      },
      ({ state, event }) =>
        Effect.as(
          options.applyChange({
            type: "task.failed",
            payload: { task, note: `attempt ${state.attempt}: ${event.note}` },
          }),
          AttemptState.GaveUp,
        ),
    )
    .on(AttemptState.Running, AttemptEvent.AgentFailed, ({ event }) =>
      Effect.as(releaseTask(event.note), AttemptState.RetryLater),
    )
    .on(AttemptState.Running, AttemptEvent.DeviceFailed, ({ event }) =>
      options
        .pauseProject(event.note)
        .pipe(Effect.andThen(releaseTask(event.note)), Effect.as(AttemptState.DeviceProblem)),
    )
    .on(AttemptState.Running, AttemptEvent.ClaimLost, () => AttemptState.ClaimLost)
    .on(AttemptState.Running, AttemptEvent.Stop, () =>
      Effect.as(releaseTask("stopped"), AttemptState.Stopped),
    )
    .final(AttemptState.Ended, () => true)
    .final(AttemptState.Stopped, () => true)
    .final(AttemptState.ClaimLost, () => true)
    .final(AttemptState.RetryLater, () => false)
    .final(AttemptState.GaveUp, () => false)
    .final(AttemptState.DeviceProblem, () => false)
}
