import type { ProjectId, ReviewStatus } from "@agent-os/domain"
import { Duration, Effect, Exit, Schema } from "effect"
import { type ActorRef, Event, Machine, State } from "effect-machine"
import type { PullRequestSyncReport } from "../PullRequestSync.ts"

export const ReviewState = State({
  /** One `syncPullRequests` round runs: PRs open, are checked, merge or go back to the agent. */
  CheckingPullRequests: {},
  /** Nothing to do until a task is verified or the next check is due. */
  WaitingForForgeChanges: { secondsToNextCheck: Schema.Int },
  /** The forge did not answer; the next try is due after the wait. */
  ForgeUnreachable: { reason: Schema.String, secondsToNextTry: Schema.Int },
  /** The project is paused: no PR opens, no merge. */
  Paused: { reason: Schema.String },
})

export const ReviewEvent = Event({
  /** An attempt ended: a task may be verified now. */
  CheckPullRequestsNow: {},
  NextCheckIsDue: {},
  PullRequestsChecked: { tasksChanged: Schema.Boolean, secondsToNextCheck: Schema.Int },
  ForgeFailed: { reason: Schema.String, secondsToNextTry: Schema.Int },
  /** The forge refused the token, or the connection is gone: the whole project pauses (R12). */
  ForgeAccessLost: { reason: Schema.String },
  Pause: { reason: Schema.String },
  Resume: {},
})

/** What the review machine tells its parent, the project run machine. */
export type ReviewResultForScheduler =
  /** Tasks moved (done, sent back, failed): the parent starts ready tasks now. */
  | { readonly _tag: "TasksChanged" }
  /** The forge access is lost: the parent pauses the project with the reason. */
  | { readonly _tag: "ForgeAccessLost"; readonly reason: string }

export interface ReviewOptions {
  readonly project: ProjectId
  /** One round of the `PullRequestSync` for the project. */
  readonly syncPullRequests: Effect.Effect<PullRequestSyncReport, { readonly _tag: string }>
  /** `review.pollSeconds`, read at each round. */
  readonly pollSeconds: Effect.Effect<number, unknown>
  readonly tellProjectRun: (news: ReviewResultForScheduler) => Effect.Effect<void>
}

const FORGE_ACCESS_ERRORS = new Set(["ForgeNotConnected", "ForgeConnectionStoreError"])

/** The poll interval when `review.pollSeconds` cannot be read. */
const DEFAULT_POLL_SECONDS = 30

const tasksChangedIn = (report: PullRequestSyncReport) =>
  report.completedTasks + report.tasksSentBackToAgent + report.failedTasks > 0

const reasonOf = (error: unknown) =>
  typeof error === "object" && error !== null && "message" in error
    ? String(error.message)
    : String(error)

/**
 * One `syncPullRequests` round, as the event that ends `CheckingPullRequests`. Uninterruptible: a
 * `CheckPullRequestsNow` during the round waits for its end, then starts the next round.
 */
export const checkPullRequests = (options: ReviewOptions) =>
  Effect.gen(function* () {
    const pollSeconds = yield* Effect.orElseSucceed(options.pollSeconds, () => DEFAULT_POLL_SECONDS)
    const round = yield* Effect.exit(options.syncPullRequests)
    if (Exit.isSuccess(round)) {
      return ReviewEvent.PullRequestsChecked({
        tasksChanged: tasksChangedIn(round.value),
        secondsToNextCheck: pollSeconds,
      })
    }
    const error = Exit.findErrorOption(round)
    const reason = error._tag === "Some" ? reasonOf(error.value) : "the review round stopped"
    if (error._tag === "Some" && FORGE_ACCESS_ERRORS.has(error.value._tag)) {
      return ReviewEvent.ForgeAccessLost({ reason })
    }
    yield* Effect.logWarning(`review of ${options.project}: ${reason}`)
    return ReviewEvent.ForgeFailed({ reason, secondsToNextTry: pollSeconds })
  }).pipe(Effect.uninterruptible)

/**
 * The review machine (docs/review.md): a child of the project run machine. It
 * runs `syncPullRequests` at start, when an attempt ends and when the next check is due. It tells the
 * parent when tasks changed, so dependents start, and when the forge access is lost, so the
 * project pauses. A paused project checks no PR until it resumes.
 */
export const makeReviewMachine = (options: ReviewOptions) =>
  Machine.make({
    state: ReviewState,
    event: ReviewEvent,
    initial: ReviewState.CheckingPullRequests,
  })
    .task(ReviewState.CheckingPullRequests, () => checkPullRequests(options), {
      onSuccess: (event) => event,
    })
    .on(ReviewState.CheckingPullRequests, ReviewEvent.PullRequestsChecked, ({ event }) => {
      const waiting = ReviewState.WaitingForForgeChanges({
        secondsToNextCheck: event.secondsToNextCheck,
      })
      return event.tasksChanged
        ? Effect.as(options.tellProjectRun({ _tag: "TasksChanged" }), waiting)
        : waiting
    })
    .on(ReviewState.CheckingPullRequests, ReviewEvent.ForgeFailed, ({ event }) =>
      ReviewState.ForgeUnreachable({
        reason: event.reason,
        secondsToNextTry: event.secondsToNextTry,
      }),
    )
    .on(ReviewState.CheckingPullRequests, ReviewEvent.ForgeAccessLost, ({ event }) =>
      Effect.as(
        options.tellProjectRun({ _tag: "ForgeAccessLost", reason: event.reason }),
        ReviewState.Paused({ reason: event.reason }),
      ),
    )
    .reenter(
      ReviewState.CheckingPullRequests,
      ReviewEvent.CheckPullRequestsNow,
      () => ReviewState.CheckingPullRequests,
    )
    .on(
      [ReviewState.WaitingForForgeChanges, ReviewState.ForgeUnreachable],
      ReviewEvent.CheckPullRequestsNow,
      () => ReviewState.CheckingPullRequests,
    )
    .on(
      [ReviewState.WaitingForForgeChanges, ReviewState.ForgeUnreachable],
      ReviewEvent.NextCheckIsDue,
      () => ReviewState.CheckingPullRequests,
    )
    .timeout(ReviewState.WaitingForForgeChanges, {
      duration: (state) => Duration.seconds(state.secondsToNextCheck),
      event: ReviewEvent.NextCheckIsDue,
    })
    .timeout(ReviewState.ForgeUnreachable, {
      duration: (state) => Duration.seconds(state.secondsToNextTry),
      event: ReviewEvent.NextCheckIsDue,
    })
    .on(
      [
        ReviewState.CheckingPullRequests,
        ReviewState.WaitingForForgeChanges,
        ReviewState.ForgeUnreachable,
        ReviewState.Paused,
      ],
      ReviewEvent.Pause,
      ({ event }) => ReviewState.Paused({ reason: event.reason }),
    )
    .on(ReviewState.Paused, ReviewEvent.Resume, () => ReviewState.CheckingPullRequests)

export type ReviewActor = Pick<
  ActorRef<typeof ReviewState.Type, typeof ReviewEvent.Type>,
  "send" | "snapshot"
>

const reviewStatusOfState = (state: typeof ReviewState.Type): ReviewStatus => {
  switch (state._tag) {
    case "CheckingPullRequests":
      return { _tag: "CheckingPullRequests" }
    case "WaitingForForgeChanges":
      return { _tag: "WaitingForForgeChanges", secondsToNextCheck: state.secondsToNextCheck }
    case "ForgeUnreachable":
      return {
        _tag: "ForgeUnreachable",
        reason: state.reason,
        secondsToNextTry: state.secondsToNextTry,
      }
    case "Paused":
      return { _tag: "Paused", reason: state.reason }
  }
}

/** The review machine of each project, so the project run machine can send it events. */
export class ReviewMachinesOfProjects {
  private readonly actors = new Map<ProjectId, ReviewActor>()

  add(project: ProjectId, actor: ReviewActor): void {
    this.actors.set(project, actor)
  }

  /** Sends the event to the project's review machine; nothing when it has none. */
  sendTo(project: ProjectId, event: typeof ReviewEvent.Type): Effect.Effect<void> {
    return Effect.suspend(() => this.actors.get(project)?.send(event) ?? Effect.void)
  }

  /** What the project's review machine does now; `undefined` when it has none. */
  reviewStatusOf(project: ProjectId): Effect.Effect<ReviewStatus | undefined> {
    return Effect.suspend(() => {
      const actor = this.actors.get(project)
      return actor === undefined
        ? Effect.undefined
        : Effect.map(actor.snapshot, reviewStatusOfState)
    })
  }
}
