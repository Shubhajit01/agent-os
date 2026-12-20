import { Change, type ProjectId, type RunAttempt, type Task, type TaskId } from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import { DateTime, type Duration, Effect, Option, Schema } from "effect"
import { type ActorRef, Event, Machine, State } from "effect-machine"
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

/** What a pass needs from the device. */
export interface PassSteps {
  readonly expireStaleClaims: Effect.Effect<void, unknown>
  readonly readyTasks: Effect.Effect<ReadonlyArray<Task>, unknown>
  /** `execution.parallel`: how many attempts this device runs at most. */
  readonly parallelAttempts: Effect.Effect<number, unknown>
  /** The claimed task, or none when another device or pass was first. */
  readonly claim: (task: Task) => Effect.Effect<Option.Option<Task>, unknown>
}

/** What an attempt needs from the device. */
export interface AttemptSteps {
  readonly runAttempt: (task: Task) => Effect.Effect<AttemptOutcome, unknown>
  readonly applyChange: (change: Change) => Effect.Effect<void>
}

export interface ProjectRunOptions {
  readonly project: ProjectId
  readonly attemptsInFlight: AttemptsInFlight
  readonly passSteps: PassSteps
  readonly attemptSteps: AttemptSteps
  /** Sends an event to this project's own run actor and waits until it is processed. */
  readonly sendToProject: (event: typeof ProjectRunEvent.Type) => Effect.Effect<void>
  /** Keeps passes one at a time over all projects. */
  readonly oneAtATime: <A>(pass: Effect.Effect<A>) => Effect.Effect<A>
  /** A pass also runs this long after the last one with no wake. */
  readonly interval: Duration.Input
  /** Run passes by themselves. Tests of single passes turn it off and call `runPass`. */
  readonly passesRunByThemselves: boolean
}

/** Starts an attempt machine as a child of the project run actor; gives the child's actor. */
export type SpawnChild = (
  id: string,
  machine: ReturnType<typeof makeAttemptMachine>,
) => Effect.Effect<AttemptActor, unknown>

/**
 * One pass of a project: `expireStale`, then claim ready tasks (R1 to R5) and start an attempt
 * machine as a child for each, while fewer than `execution.parallel` attempts run on this
 * device. Gives the count of attempts it started.
 */
export const runPass = (options: ProjectRunOptions, spawnChild: SpawnChild) =>
  options.oneAtATime(
    Effect.gen(function* () {
      const steps = options.passSteps
      yield* steps.expireStaleClaims
      const parallelAttempts = yield* steps.parallelAttempts
      let startedCount = 0
      for (const task of yield* steps.readyTasks) {
        if (options.attemptsInFlight.count >= parallelAttempts) break
        const claimed = yield* steps.claim(task)
        if (Option.isNone(claimed)) continue
        yield* startAttempt(options, claimed.value, spawnChild)
        startedCount += 1
      }
      return startedCount
    }).pipe(
      Effect.catch((error) => Effect.as(Effect.logWarning("scheduler: a pass failed", error), 0)),
      // A pause during a pass must not leave a claimed task with no attempt.
      Effect.uninterruptible,
    ),
  )

const startAttempt = (options: ProjectRunOptions, task: Task, spawnChild: SpawnChild) =>
  Effect.gen(function* () {
    options.attemptsInFlight.add(options.project, {
      task: task.id,
      attempt: task.attempts,
      since: yield* DateTime.now,
    })
    const child = yield* spawnChild(
      `attempt-${task.id}-${task.attempts}`,
      makeAttemptMachine({ ...options, task }),
    )
    options.attemptsInFlight.attachActor(task.id, child)
  })

function startNextPassNow({ event }: { readonly event: { readonly startNextPassNow: boolean } }) {
  return event.startNextPassNow
}

/**
 * The project run machine, the parent: it runs the passes of a project and owns their attempt
 * machines as children. A pass runs on start, on a wake, after a child that ran to its end or
 * was stopped, and after the interval with no wake. A wake during a pass runs one more pass
 * after it. The user's pause stops the children; a device problem from a child pauses the
 * project and lets the other children run on. A paused project runs no pass until it resumes.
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
        Effect.as(
          options.attemptsInFlight.stopAll(options.project),
          ProjectRunState.Paused({ reason: event.reason }),
        ),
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
    .task(
      ProjectRunState.Passing,
      ({ self }) => runPass(options, (id, machine) => Effect.orDie(self.spawn(id, machine))),
      { onSuccess: () => ProjectRunEvent.PassEnded },
    )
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

type AttemptActor = Pick<
  ActorRef<typeof AttemptState.Type, typeof AttemptEvent.Type>,
  "send" | "call"
>

/** The attempts that run on this device, over all projects, with their child actors. */
export class AttemptsInFlight {
  private readonly entries = new Map<
    TaskId,
    { readonly project: ProjectId; readonly attempt: RunAttempt; actor?: AttemptActor }
  >()

  get count(): number {
    return this.entries.size
  }

  of(project: ProjectId): ReadonlyArray<RunAttempt> {
    return [...this.entries.values()]
      .filter((entry) => entry.project === project)
      .map((entry) => entry.attempt)
  }

  add(project: ProjectId, attempt: RunAttempt): void {
    this.entries.set(attempt.task, { project, attempt })
  }

  /** Only while the attempt runs: a child that has already ended stays gone. */
  attachActor(task: TaskId, actor: AttemptActor): void {
    const entry = this.entries.get(task)
    if (entry !== undefined) entry.actor = actor
  }

  remove(task: TaskId): void {
    this.entries.delete(task)
  }

  /** Stops the attempts of a project, or of all projects, and waits until each is released. */
  stopAll(project?: ProjectId): Effect.Effect<void> {
    return Effect.suspend(() =>
      Effect.forEach(
        [...this.entries.values()].filter(
          (entry) => project === undefined || entry.project === project,
        ),
        (entry) =>
          entry.actor === undefined
            ? Effect.void
            : Effect.ignore(
                project === undefined
                  ? entry.actor.call(AttemptEvent.Stop)
                  : entry.actor.send(AttemptEvent.Stop),
              ),
        { discard: true },
      ),
    )
  }
}

const eventForAttemptError = (error: unknown) => {
  if (tagOf(error) === "ClaimLost") return AttemptEvent.ClaimLost
  const note = reasonOf(error)
  return AGENT_ERRORS.has(tagOf(error))
    ? AttemptEvent.AgentFailed({ note })
    : AttemptEvent.DeviceFailed({ note })
}

/**
 * The attempt machine, a child of the project run machine: one attempt of a claimed task. It
 * runs the attempt, applies the change for how it ended, and tells its parent: `AttemptEnded`
 * (start the next pass now, or after the interval after an error), and `DeviceProblem` first
 * for an error of the device.
 */
export const makeAttemptMachine = (
  options: Pick<ProjectRunOptions, "attemptsInFlight" | "attemptSteps" | "sendToProject"> & {
    readonly task: Task
  },
) => {
  const task = options.task.id
  const tellParentTheAttemptEnded = (startNextPassNow: boolean) =>
    Effect.suspend(() => {
      options.attemptsInFlight.remove(task)
      return options.sendToProject(ProjectRunEvent.AttemptEnded({ startNextPassNow }))
    })
  const end = (change: Change | undefined, startNextPassNow: boolean) =>
    (change === undefined ? Effect.void : options.attemptSteps.applyChange(change)).pipe(
      Effect.andThen(tellParentTheAttemptEnded(startNextPassNow)),
    )
  const released = (note: string): Change => ({ type: "task.released", payload: { task, note } })

  return Machine.make({
    state: AttemptState,
    event: AttemptEvent,
    initial: AttemptState.Running({ attempt: options.task.attempts }),
  })
    .task(
      AttemptState.Running,
      () =>
        options.attemptSteps
          .runAttempt(options.task)
          .pipe(Effect.catchDefect((defect) => Effect.fail(defect))),
      {
        onSuccess: (outcome) => AttemptEvent.TurnFinished({ change: finalChange(task, outcome) }),
        onFailure: eventForAttemptError,
      },
    )
    .on(AttemptState.Running, AttemptEvent.TurnFinished, ({ event }) =>
      Effect.as(end(event.change, true), AttemptState.Ended),
    )
    .when(
      AttemptState.Running,
      AttemptEvent.AgentFailed,
      function isLastAttempt({ state }) {
        return state.attempt >= MAX_ATTEMPTS
      },
      ({ state, event }) =>
        Effect.as(
          end(
            {
              type: "task.failed",
              payload: { task, note: `attempt ${state.attempt}: ${event.note}` },
            },
            false,
          ),
          AttemptState.GaveUp,
        ),
    )
    .on(AttemptState.Running, AttemptEvent.AgentFailed, ({ event }) =>
      Effect.as(end(released(event.note), false), AttemptState.RetryLater),
    )
    .on(AttemptState.Running, AttemptEvent.DeviceFailed, ({ event }) =>
      options
        .sendToProject(ProjectRunEvent.DeviceProblem({ reason: event.note }))
        .pipe(
          Effect.andThen(end(released(event.note), false)),
          Effect.as(AttemptState.DeviceProblem),
        ),
    )
    .on(AttemptState.Running, AttemptEvent.ClaimLost, () =>
      Effect.as(end(undefined, true), AttemptState.ClaimLost),
    )
    .on(AttemptState.Running, AttemptEvent.Stop, () =>
      Effect.as(end(released("stopped"), true), AttemptState.Stopped),
    )
    .final(AttemptState.Ended)
    .final(AttemptState.Stopped)
    .final(AttemptState.ClaimLost)
    .final(AttemptState.RetryLater)
    .final(AttemptState.GaveUp)
    .final(AttemptState.DeviceProblem)
}
