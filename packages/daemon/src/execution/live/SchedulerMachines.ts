import { Change } from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import { type Duration, Effect, Schema } from "effect"
import { Event, Machine, State } from "effect-machine"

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

export const ProjectRunState = State({
  Idle: {},
  Passing: { wokenDuringPass: Schema.Boolean },
  Paused: { reason: Schema.String },
})

export const ProjectRunEvent = Event({
  Wake: {},
  IntervalElapsed: {},
  PassEnded: {},
  Pause: { reason: Schema.String },
  Resume: {},
})

export interface AutomaticPasses {
  /** One pass: claim ready tasks and start their attempts. */
  readonly runPass: Effect.Effect<void>
  /** A pass also runs this long after the last one with no wake. */
  readonly interval: Duration.Input
}

/**
 * When a project runs its passes. A pass runs on start, on a wake, and after the interval with
 * no wake. A wake during a pass runs one more pass after it. A paused project runs no pass until
 * it resumes. With no `AutomaticPasses` the machine keeps only the states: the caller runs passes.
 */
export const makeProjectRunMachine = (automaticPasses: AutomaticPasses | undefined) => {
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
    .on(ProjectRunState.Passing, ProjectRunEvent.Wake, () =>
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
      ({ event }) => ProjectRunState.Paused({ reason: event.reason }),
    )
    .on(ProjectRunState.Paused, ProjectRunEvent.Resume, () =>
      ProjectRunState.Passing({ wokenDuringPass: false }),
    )
  if (automaticPasses === undefined) return transitions
  return transitions
    .task(ProjectRunState.Passing, () => automaticPasses.runPass, {
      onSuccess: () => ProjectRunEvent.PassEnded,
    })
    .timeout(ProjectRunState.Idle, {
      duration: automaticPasses.interval,
      event: ProjectRunEvent.IntervalElapsed,
    })
}

export const AttemptState = State({
  Running: { attempt: Schema.Int },
  /** The attempt ran to its end; `change` is its final change. */
  Ended: { change: Change },
  /** A pause or a daemon stop interrupted the attempt. */
  Stopped: {},
  /** An agent error before `MAX_ATTEMPTS`: release the task. */
  RetryLater: { note: Schema.String },
  /** An agent error at `MAX_ATTEMPTS`: fail the task. */
  GaveUp: { note: Schema.String },
  /** An error of the device: release the task and pause the project. */
  DeviceProblem: { note: Schema.String },
  /** Another device or `expireStale` took the claim: nothing to apply. */
  ClaimLost: {},
})

export type AttemptEnd = Exclude<typeof AttemptState.Type, { readonly _tag: "Running" }>

export const AttemptEvent = Event({
  TurnFinished: { change: Change },
  AgentFailed: { note: Schema.String },
  DeviceFailed: { note: Schema.String },
  ClaimLost: {},
  Stop: {},
})

const eventForAttemptError = (error: unknown) => {
  if (tagOf(error) === "ClaimLost") return AttemptEvent.ClaimLost
  const note = reasonOf(error)
  return AGENT_ERRORS.has(tagOf(error))
    ? AttemptEvent.AgentFailed({ note })
    : AttemptEvent.DeviceFailed({ note })
}

/**
 * One attempt of a claimed task, from its run to how it ended. `runAttempt` gives the final
 * change of an attempt that ran to its end; any error or defect of it decides the end.
 */
export const makeAttemptMachine = (options: {
  readonly attempt: number
  readonly runAttempt: Effect.Effect<Change, unknown>
}) =>
  Machine.make({
    state: AttemptState,
    event: AttemptEvent,
    initial: AttemptState.Running({ attempt: options.attempt }),
  })
    .task(
      AttemptState.Running,
      () => options.runAttempt.pipe(Effect.catchDefect((defect) => Effect.fail(defect))),
      {
        onSuccess: (change) => AttemptEvent.TurnFinished({ change }),
        onFailure: eventForAttemptError,
      },
    )
    .on(AttemptState.Running, AttemptEvent.TurnFinished, ({ event }) =>
      AttemptState.Ended({ change: event.change }),
    )
    .when(
      AttemptState.Running,
      AttemptEvent.AgentFailed,
      function isLastAttempt({ state }) {
        return state.attempt >= MAX_ATTEMPTS
      },
      ({ state, event }) =>
        AttemptState.GaveUp({ note: `attempt ${state.attempt}: ${event.note}` }),
    )
    .on(AttemptState.Running, AttemptEvent.AgentFailed, ({ event }) =>
      AttemptState.RetryLater({ note: event.note }),
    )
    .on(AttemptState.Running, AttemptEvent.DeviceFailed, ({ event }) =>
      AttemptState.DeviceProblem({ note: event.note }),
    )
    .on(AttemptState.Running, AttemptEvent.ClaimLost, () => AttemptState.ClaimLost)
    .on(AttemptState.Running, AttemptEvent.Stop, () => AttemptState.Stopped)
    .final(AttemptState.Ended, ({ state }) => state)
    .final(AttemptState.Stopped, ({ state }) => state)
    .final(AttemptState.RetryLater, ({ state }) => state)
    .final(AttemptState.GaveUp, ({ state }) => state)
    .final(AttemptState.DeviceProblem, ({ state }) => state)
    .final(AttemptState.ClaimLost, ({ state }) => state)
