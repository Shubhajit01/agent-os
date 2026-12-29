import { Schema } from "effect"
import { TaskId } from "./Ids.ts"

/**
 * The agent's final answer for one attempt (docs/execution.md, D5). The runner asks
 * for it with `outputSchema` and decodes it. The diff check runs after it.
 */
export const RunOutcome = Schema.Struct({
  /** `changed`: the agent changed files. `no-change`: nothing to do. */
  outcome: Schema.Literals(["changed", "no-change", "failed"]),
  summary: Schema.String,
  /**
   * One line per acceptance criterion of the task, in the same order. The criterion's text is not in
   * it: the task has it, and each word that the agent writes costs money.
   */
  criteria: Schema.Array(Schema.Struct({ met: Schema.Boolean, evidence: Schema.String })),
  /**
   * The title of the task's PR, as a Conventional Commits subject. With none, or
   * one that is not Conventional Commits, the runner uses the title of the task.
   */
  pullRequestTitle: Schema.optionalKey(Schema.NonEmptyString),
})
export type RunOutcome = typeof RunOutcome.Type

/** One attempt in flight on this device. */
export const AttemptInFlight = Schema.Struct({
  task: TaskId,
  attempt: Schema.Int,
  since: Schema.DateTimeUtcFromString,
})
export type AttemptInFlight = typeof AttemptInFlight.Type

/** Why a project's scheduler paused. */
export const PauseReason = Schema.Union([
  /** `scheduler.pause`: the user's safety stop. */
  Schema.TaggedStruct("PausedByUser", {}),
  /**
   * An error of the device stopped it, such as no agent sign-in or no forge access: `errorCode`
   * is the error's tag (`AgentAuthRequired`), `message` its text. `task` is the task whose attempt
   * met the error; none when the error came from the check of the PRs.
   */
  Schema.TaggedStruct("PausedByError", {
    errorCode: Schema.String,
    message: Schema.String,
    task: Schema.optionalKey(TaskId),
  }),
])
export type PauseReason = typeof PauseReason.Type

/** Two pauses by the same error and task are the same problem; a pause by the user is no error. */
export const isSamePause = (first: PauseReason | undefined, second: PauseReason): boolean =>
  first?._tag === "PausedByError" &&
  second._tag === "PausedByError" &&
  first.errorCode === second.errorCode &&
  first.task === second.task

/**
 * What the scheduler of a project does with the PRs of verified tasks now (docs/review.md):
 * it opens, checks and merges them in each round.
 */
export const ReviewStatus = Schema.Union([
  Schema.TaggedStruct("CheckingPullRequests", {}),
  Schema.TaggedStruct("WaitingForForgeChanges", { secondsToNextCheck: Schema.Int }),
  Schema.TaggedStruct("ForgeUnreachable", {
    reason: Schema.String,
    secondsToNextTry: Schema.Int,
  }),
  Schema.TaggedStruct("Paused", { reason: PauseReason }),
])
export type ReviewStatus = typeof ReviewStatus.Type

/**
 * The agent refused work because the usage limit of its account is reached. No task starts, in any
 * project, until `triesAgainAt`; then the work goes on by itself. PRs are still checked and merged.
 */
export const UsageLimitWait = Schema.Struct({ triesAgainAt: Schema.DateTimeUtcFromString })
export type UsageLimitWait = typeof UsageLimitWait.Type

/** What `agent-os scheduler status` shows for one project. */
export const SchedulerStatus = Schema.Struct({
  paused: Schema.Boolean,
  /** Why the scheduler paused: the user, or an error such as `AgentAuthRequired`. */
  reason: Schema.optionalKey(PauseReason),
  /** The `execution.parallel` setting: attempts per device, over all projects. */
  parallel: Schema.Int,
  inFlight: Schema.Array(AttemptInFlight),
  usageLimitWait: Schema.optionalKey(UsageLimitWait),
  /** Not set by older daemons. */
  review: Schema.optionalKey(ReviewStatus),
})
export type SchedulerStatus = typeof SchedulerStatus.Type
