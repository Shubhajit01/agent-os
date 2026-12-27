import { Schema } from "effect"
import { DiscussionId } from "./Ids.ts"

/**
 * Review and merge (docs/review.md). The PullRequestSync reads `PullRequestFacts`
 * from the forge and the Store, and `mergeProblems` (a pure function) gives the
 * `MergeProblem`s that stop a merge. No problem: the PR is "mergeable with no issues".
 */

/** The PR text that the agent gives at the end of a changed attempt; stored by `task.verified`. */
export const PullRequestText = Schema.Struct({
  /** A Conventional Commits subject: with a squash merge it becomes the commit on the base. */
  title: Schema.NonEmptyString,
  body: Schema.String,
})
export type PullRequestText = typeof PullRequestText.Type

/** Why a task goes back to the agent (`task.rework.needed`). */
export const ReworkReason = Schema.Literals(["conflict", "checks-failed", "changes-requested"])
export type ReworkReason = typeof ReworkReason.Type

/** The last lines that the CI job of one failed check wrote. */
export const FailedCheckLog = Schema.Struct({
  check: Schema.String,
  lastLines: Schema.String,
})
export type FailedCheckLog = typeof FailedCheckLog.Type

/** Why the PullRequestSync sends a task back to the agent, and what the agent must fix. */
export const ReworkRequest = Schema.Struct({
  reason: ReworkReason,
  /** The conflict files, the failed check names, or the review comments. */
  details: Schema.String,
  /** Only for the prompt of the next attempt. Left out when no check failed or the forge has no log. */
  failedCheckLogs: Schema.optionalKey(Schema.Array(FailedCheckLog)),
})
export type ReworkRequest = typeof ReworkRequest.Type

/** A task goes back to the agent at most this many times; the next need fails it (R7). */
export const MAX_REWORK_ROUNDS = 3

/** `review.merge`: `auto`, the PullRequestSync merges; `manual`, a person merges in the forge. */
export const MergeMode = Schema.Literals(["auto", "manual"])
export type MergeMode = typeof MergeMode.Type

export const PullRequestState = Schema.Literals(["open", "closed", "merged"])
export type PullRequestState = typeof PullRequestState.Type

/** One required check (a status context of the base branch protection) on the PR head. */
export const RequiredCheck = Schema.Struct({
  name: Schema.String,
  state: Schema.Literals(["pending", "success", "failure"]),
})
export type RequiredCheck = typeof RequiredCheck.Type

/** The last review of one reviewer (an earlier review of the same reviewer does not count). */
export const LatestReview = Schema.Struct({
  reviewer: Schema.String,
  verdict: Schema.Literals(["approved", "changes-requested", "commented"]),
  /** The review text and its line comments, for the prompt of the next attempt. */
  comments: Schema.Array(Schema.String),
})
export type LatestReview = typeof LatestReview.Type

/**
 * What the PullRequestSync knows about the PR of one `in_review` task. M4 (the task is `in_review`)
 * holds for each PR it checks, because it checks only those tasks.
 */
export const PullRequestFacts = Schema.Struct({
  number: Schema.Int,
  state: PullRequestState,
  /** The commit that the merge made on the base branch; set when `state` is `merged`. */
  mergeCommit: Schema.optionalKey(Schema.String),
  /** The head commit of the PR, as the forge sees it. */
  pullRequestHead: Schema.String,
  /** The latest commit of the branch `agent-os/<task>` on the forge. */
  branchHead: Schema.String,
  /** False when the PR cannot merge without a conflict (M2). */
  mergesWithoutConflict: Schema.Boolean,
  /** True when the base branch has commits that the PR branch does not have. */
  behindBaseBranch: Schema.Boolean,
  requiredChecks: Schema.Array(RequiredCheck),
  latestReviews: Schema.Array(LatestReview),
  /** Open discussions whose `blocks` names the task (M6), from the Store. */
  openDiscussions: Schema.Array(DiscussionId),
})
export type PullRequestFacts = typeof PullRequestFacts.Type

/**
 * One thing that stops a merge, with what the PullRequestSync does about it. The tag says the
 * problem; the comment says the step.
 */
export const MergeProblem = Schema.Union([
  /** M1. A person closed the PR with no merge: `task.failed` (R8). */
  Schema.TaggedStruct("PullRequestClosed", {}),
  /** M1. The PR head is not the branch head yet (a push is in progress): wait. */
  Schema.TaggedStruct("PullRequestHeadIsOld", {}),
  /** M2. The PR conflicts with the base branch: `task.rework.needed` (conflict). */
  Schema.TaggedStruct("MergeConflict", {}),
  /** The base branch moved, with no conflict: the forge updates the PR branch (R5). */
  Schema.TaggedStruct("BehindBaseBranch", {}),
  /** M3. A required check has no result yet: wait. */
  Schema.TaggedStruct("RequiredChecksPending", { checks: Schema.Array(Schema.String) }),
  /** M3. A required check failed: `task.rework.needed` (checks-failed). */
  Schema.TaggedStruct("RequiredChecksFailed", { checks: Schema.Array(Schema.String) }),
  /** M5. A reviewer asks for changes: `task.rework.needed` (changes-requested). */
  Schema.TaggedStruct("ChangesRequested", { comments: Schema.Array(Schema.String) }),
  /** M6. An open discussion names the task: wait for the answer. */
  Schema.TaggedStruct("OpenDiscussion", { discussions: Schema.Array(DiscussionId) }),
])
export type MergeProblem = typeof MergeProblem.Type
