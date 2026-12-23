import {
  type AttemptInFlight,
  Change,
  type ProjectId,
  type Task,
  type TaskId,
} from "@agent-os/domain"
import { describeError, type TaggedFailure } from "@agent-os/protocol"
import { DateTime, type Duration, Effect, Option, Schema } from "effect"
import { type ActorRef, Event, Machine, State } from "effect-machine"
import type { AttemptOutcome } from "../TaskRunner.ts"
import {
  makeReviewMachine,
  type ReviewActor,
  ReviewEvent,
  type ReviewMachinesOfProjects,
  type ReviewOptions,
  type ReviewResultForScheduler,
} from "./ReviewMachine.ts"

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

export const ProjectRunState = State({
  WaitingForWork: {},
  StartingReadyTasks: {},
  Paused: { reason: Schema.String },
})

export const ProjectRunEvent = Event({
  Wake: {},
  IntervalElapsed: {},
  ReadyTasksStarted: {},
  AttemptEnded: { startReadyTasksNow: Schema.Boolean },
  /** The user pauses: attempts in flight stop. */
  Pause: { reason: Schema.String },
  /** An attempt hit an error of the device: no new claims; other attempts run on. */
  DeviceProblem: { reason: Schema.String },
  Resume: {},
})

/** What claiming ready tasks needs from the device. */
export interface ClaimSteps {
  readonly expireStaleClaims: Effect.Effect<void, unknown>
  readonly readyTasks: Effect.Effect<ReadonlyArray<Task>, unknown>
  /** `execution.parallel`: how many attempts this device runs at most. */
  readonly parallelAttempts: Effect.Effect<number, unknown>
  /** The claimed task, or none when another device or claim was first. */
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
  readonly claimSteps: ClaimSteps
  readonly attemptSteps: AttemptSteps
  /** Sends an event to this project's own run actor and waits until it is processed. */
  readonly sendToProject: (event: typeof ProjectRunEvent.Type) => Effect.Effect<void>
  /** Keeps `claimAndStartReadyTasks` one at a time over all projects. */
  readonly oneClaimRoundAtATime: <A>(claimRound: Effect.Effect<A>) => Effect.Effect<A>
  /** Ready tasks are also claimed this long after the last time with no wake. */
  readonly interval: Duration.Input
  /**
   * Claim ready tasks in `StartingReadyTasks` by itself. Tests of single rounds turn it off and
   * call `claimAndStartReadyTasks`.
   */
  readonly claimsOnItsOwn: boolean
  /** The review machine of each project: the parent tells it about ended attempts and pauses. */
  readonly reviewMachines: ReviewMachinesOfProjects
  readonly reviewSteps: ReviewSteps
  /** Start the review machine as a child. Tests of the claims alone turn it off. */
  readonly checksPullRequestsOnItsOwn: boolean
}

/** What the review machine needs from the device. */
export interface ReviewSteps {
  readonly syncPullRequests: ReviewOptions["syncPullRequests"]
  readonly pollSeconds: ReviewOptions["pollSeconds"]
}

/** Starts an attempt machine as a child of the project run actor; gives the child's actor. */
export type StartAttemptMachine = (
  id: string,
  machine: ReturnType<typeof makeAttemptMachine>,
) => Effect.Effect<AttemptActor, unknown>

/**
 * `releaseTasksWithExpiredClaims`, then claim ready tasks (R1 to R5) and start an attempt machine as a child for
 * each, while fewer than `execution.parallel` attempts run on this device. Gives the count of
 * attempts it started.
 */
export const claimAndStartReadyTasks = (
  options: ProjectRunOptions,
  spawnChild: StartAttemptMachine,
) =>
  options.oneClaimRoundAtATime(
    Effect.gen(function* () {
      const steps = options.claimSteps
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
      Effect.catch((error) =>
        Effect.as(Effect.logWarning("scheduler: claiming ready tasks failed", error), 0),
      ),
      // A pause while claiming must not leave a claimed task with no attempt.
      Effect.uninterruptible,
    ),
  )

const startAttempt = (options: ProjectRunOptions, task: Task, spawnChild: StartAttemptMachine) =>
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

/** Tells the parent what the review machine found: a wake, or a pause of the project. */
const forwardReviewResultToScheduler =
  (options: ProjectRunOptions) => (news: ReviewResultForScheduler) =>
    news._tag === "TasksChanged"
      ? options.sendToProject(ProjectRunEvent.Wake)
      : options.sendToProject(ProjectRunEvent.DeviceProblem({ reason: news.reason }))

const startReviewMachineAsChild = (
  options: ProjectRunOptions,
  self: { readonly spawn: SpawnReviewChild },
) =>
  Effect.gen(function* () {
    const reviewActor = yield* Effect.orDie(
      self.spawn(
        `review-${options.project}`,
        makeReviewMachine({
          project: options.project,
          ...options.reviewSteps,
          tellProjectRun: forwardReviewResultToScheduler(options),
        }),
      ),
    )
    options.reviewMachines.add(options.project, reviewActor)
  })

type SpawnReviewChild = (
  id: string,
  machine: ReturnType<typeof makeReviewMachine>,
) => Effect.Effect<ReviewActor, unknown>

function startReadyTasksNow({
  event,
}: {
  readonly event: { readonly startReadyTasksNow: boolean }
}) {
  return event.startReadyTasksNow
}

/**
 * The project run machine, the parent: it claims the ready tasks of a project and owns their
 * attempt machines as children. It goes to `StartingReadyTasks` on start, on a wake, after a child
 * that ran to its end or was stopped, and after the interval with no wake. A wake while it starts
 * ready tasks re-enters the state: the round in progress ends, then one more starts, so no wake
 * is lost. The user's pause stops the children; a device problem from a child pauses the project
 * and lets the other children run on. A paused project claims nothing until it resumes.
 */
export const makeProjectRunMachine = (options: ProjectRunOptions) => {
  const pauseReviewMachine = (reason: string) =>
    options.reviewMachines.sendTo(options.project, ReviewEvent.Pause({ reason }))
  const checkPullRequestsAndStartReadyTasks = () =>
    Effect.as(
      options.reviewMachines.sendTo(options.project, ReviewEvent.CheckPullRequestsNow),
      ProjectRunState.StartingReadyTasks,
    )
  const transitions = Machine.make({
    state: ProjectRunState,
    event: ProjectRunEvent,
    initial: ProjectRunState.StartingReadyTasks,
  })
    .on(
      ProjectRunState.WaitingForWork,
      ProjectRunEvent.Wake,
      () => ProjectRunState.StartingReadyTasks,
    )
    .on(
      ProjectRunState.WaitingForWork,
      ProjectRunEvent.IntervalElapsed,
      () => ProjectRunState.StartingReadyTasks,
    )
    .when(
      ProjectRunState.WaitingForWork,
      ProjectRunEvent.AttemptEnded,
      startReadyTasksNow,
      checkPullRequestsAndStartReadyTasks,
    )
    .reenter(
      ProjectRunState.StartingReadyTasks,
      ProjectRunEvent.Wake,
      () => ProjectRunState.StartingReadyTasks,
    )
    .reenterWhen(
      ProjectRunState.StartingReadyTasks,
      ProjectRunEvent.AttemptEnded,
      startReadyTasksNow,
      checkPullRequestsAndStartReadyTasks,
    )
    .on(
      ProjectRunState.StartingReadyTasks,
      ProjectRunEvent.ReadyTasksStarted,
      () => ProjectRunState.WaitingForWork,
    )
    .on(
      [ProjectRunState.WaitingForWork, ProjectRunState.StartingReadyTasks, ProjectRunState.Paused],
      ProjectRunEvent.Pause,
      ({ event }) =>
        Effect.as(
          Effect.andThen(
            options.attemptsInFlight.sendStopToAttemptsOf(options.project),
            pauseReviewMachine(event.reason),
          ),
          ProjectRunState.Paused({ reason: event.reason }),
        ),
    )
    .on(
      [ProjectRunState.WaitingForWork, ProjectRunState.StartingReadyTasks, ProjectRunState.Paused],
      ProjectRunEvent.DeviceProblem,
      ({ event }) =>
        Effect.as(
          pauseReviewMachine(event.reason),
          ProjectRunState.Paused({ reason: event.reason }),
        ),
    )
    .on(ProjectRunState.Paused, ProjectRunEvent.Resume, () =>
      Effect.as(
        options.reviewMachines.sendTo(options.project, ReviewEvent.Resume),
        ProjectRunState.StartingReadyTasks,
      ),
    )
  const withReviewMachine = options.checksPullRequestsOnItsOwn
    ? transitions.background(({ self }) => startReviewMachineAsChild(options, self))
    : transitions
  if (!options.claimsOnItsOwn) return withReviewMachine
  return withReviewMachine
    .task(
      ProjectRunState.StartingReadyTasks,
      ({ self }) =>
        claimAndStartReadyTasks(options, (id, machine) => Effect.orDie(self.spawn(id, machine))),
      { onSuccess: () => ProjectRunEvent.ReadyTasksStarted },
    )
    .timeout(ProjectRunState.WaitingForWork, {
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
  /** Another device or `releaseTasksWithExpiredClaims` took the claim; nothing to apply. */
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
    { readonly project: ProjectId; readonly attempt: AttemptInFlight; actor?: AttemptActor }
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

  /** Only while the attempt runs: a child that has already ended stays gone. */
  attachActor(task: TaskId, actor: AttemptActor): void {
    const entry = this.entries.get(task)
    if (entry !== undefined) entry.actor = actor
  }

  remove(task: TaskId): void {
    this.entries.delete(task)
  }

  /** Sends a stop to each attempt of the project; the attempts release their tasks soon after. */
  sendStopToAttemptsOf(project: ProjectId): Effect.Effect<void> {
    return Effect.suspend(() =>
      Effect.forEach(
        this.actorsWhere((entry) => entry.project === project),
        (actor) => actor.send(AttemptEvent.Stop),
        { discard: true },
      ),
    )
  }

  /** Stops every attempt and waits until each has released its task (a daemon stop). */
  stopEveryAttemptAndWait(): Effect.Effect<void> {
    return Effect.suspend(() =>
      Effect.forEach(
        this.actorsWhere(() => true),
        (actor) => Effect.ignore(actor.call(AttemptEvent.Stop)),
        { discard: true },
      ),
    )
  }

  private actorsWhere(
    isWanted: (entry: { readonly project: ProjectId }) => boolean,
  ): ReadonlyArray<AttemptActor> {
    return [...this.entries.values()]
      .filter(isWanted)
      .flatMap((entry) => (entry.actor === undefined ? [] : [entry.actor]))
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
 * (start ready tasks now, or after the interval after an error), and `DeviceProblem` first
 * for an error of the device.
 */
export const makeAttemptMachine = (
  options: Pick<ProjectRunOptions, "attemptsInFlight" | "attemptSteps" | "sendToProject"> & {
    readonly task: Task
  },
) => {
  const task = options.task.id
  const tellParentTheAttemptEnded = (startReadyTasksNow: boolean) =>
    Effect.suspend(() => {
      options.attemptsInFlight.remove(task)
      return options.sendToProject(ProjectRunEvent.AttemptEnded({ startReadyTasksNow }))
    })
  const finishAttempt = (change: Change | undefined, startReadyTasksNow: boolean) =>
    (change === undefined ? Effect.void : options.attemptSteps.applyChange(change)).pipe(
      Effect.andThen(tellParentTheAttemptEnded(startReadyTasksNow)),
    )
  const releaseChange = (note: string): Change => ({
    type: "task.released",
    payload: { task, note },
  })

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
      Effect.as(finishAttempt(event.change, true), AttemptState.Ended),
    )
    .when(
      AttemptState.Running,
      AttemptEvent.AgentFailed,
      function isLastAttempt({ state }) {
        return state.attempt >= MAX_ATTEMPTS
      },
      ({ state, event }) =>
        Effect.as(
          finishAttempt(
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
      Effect.as(finishAttempt(releaseChange(event.note), false), AttemptState.RetryLater),
    )
    .on(AttemptState.Running, AttemptEvent.DeviceFailed, ({ event }) =>
      options
        .sendToProject(ProjectRunEvent.DeviceProblem({ reason: event.note }))
        .pipe(
          Effect.andThen(finishAttempt(releaseChange(event.note), false)),
          Effect.as(AttemptState.DeviceProblem),
        ),
    )
    .on(AttemptState.Running, AttemptEvent.ClaimLost, () =>
      Effect.as(finishAttempt(undefined, true), AttemptState.ClaimLost),
    )
    .on(AttemptState.Running, AttemptEvent.Stop, () =>
      Effect.as(finishAttempt(releaseChange("stopped"), true), AttemptState.Stopped),
    )
    .final(AttemptState.Ended)
    .final(AttemptState.Stopped)
    .final(AttemptState.ClaimLost)
    .final(AttemptState.RetryLater)
    .final(AttemptState.GaveUp)
    .final(AttemptState.DeviceProblem)
}
