import { Schema } from "effect"
import { TaskId } from "./Ids.ts"

/**
 * The agent's final answer for one attempt (docs/execution.md, D5). The runner asks
 * for it with `outputSchema` and decodes it. The diff check runs after it.
 */
export const RunOutcome = Schema.Struct({
  /** `changed`: the agent committed and pushed work. `no-change`: nothing to do. */
  outcome: Schema.Literals(["changed", "no-change", "failed"]),
  summary: Schema.String,
  /** One line per acceptance criterion of the task, in the same order. */
  criteria: Schema.Array(
    Schema.Struct({ text: Schema.String, met: Schema.Boolean, evidence: Schema.String }),
  ),
  /**
   * The title of the task's PR, as a Conventional Commits subject. Needed when `outcome` is
   * `changed`: the runner fails the attempt without it.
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

/**
 * What the review machine of a project does now (docs/plans/review-and-merge.md). It opens,
 * checks and merges the PRs of verified tasks.
 */
export const ReviewStatus = Schema.Union([
  Schema.TaggedStruct("CheckingPullRequests", {}),
  Schema.TaggedStruct("WaitingForForgeChanges", { secondsToNextCheck: Schema.Int }),
  Schema.TaggedStruct("ForgeUnreachable", {
    reason: Schema.String,
    secondsToNextTry: Schema.Int,
  }),
  Schema.TaggedStruct("Paused", { reason: Schema.String }),
])
export type ReviewStatus = typeof ReviewStatus.Type

/** What `agent-os scheduler status` shows for one project. */
export const SchedulerStatus = Schema.Struct({
  paused: Schema.Boolean,
  /** Why the scheduler paused: the user, or an error such as `AgentAuthRequired`. */
  reason: Schema.optionalKey(Schema.String),
  /** The `execution.parallel` setting: attempts per device, over all projects. */
  parallel: Schema.Int,
  inFlight: Schema.Array(AttemptInFlight),
  /** Not set while the project has no review machine yet. */
  review: Schema.optionalKey(ReviewStatus),
})
export type SchedulerStatus = typeof SchedulerStatus.Type
