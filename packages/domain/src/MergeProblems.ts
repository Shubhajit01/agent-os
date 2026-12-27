import { Schema } from "effect"
import {
  type MergeMode,
  type MergeProblem,
  type PullRequestFacts,
  type RequiredCheck,
  ReworkReason,
} from "./Review.ts"

/**
 * The problems that stop the merge of one PR (M1 to M6 in docs/review.md).
 * Empty: the PR is mergeable with no issues. A closed PR gives only `PullRequestClosed`. A
 * merged PR gives none: the PullRequestSync applies `task.done` before it asks. With no required
 * check, M3 passes (R3).
 */
export const mergeProblems = (facts: PullRequestFacts): ReadonlyArray<MergeProblem> => {
  if (facts.state === "closed") return [{ _tag: "PullRequestClosed" }]
  if (facts.state === "merged") return []
  return [
    ...headProblems(facts),
    ...baseBranchProblems(facts),
    ...requiredCheckProblems(facts.requiredChecks),
    ...reviewProblems(facts),
    ...discussionProblems(facts),
  ]
}

const headProblems = (facts: PullRequestFacts): ReadonlyArray<MergeProblem> =>
  facts.pullRequestHead === facts.branchHead ? [] : [{ _tag: "PullRequestHeadIsOld" }]

const baseBranchProblems = (facts: PullRequestFacts): ReadonlyArray<MergeProblem> => {
  if (!facts.mergesWithoutConflict) return [{ _tag: "MergeConflict" }]
  if (facts.behindBaseBranch) return [{ _tag: "BehindBaseBranch" }]
  return []
}

const namesOfChecksIn = (
  checks: ReadonlyArray<RequiredCheck>,
  state: RequiredCheck["state"],
): ReadonlyArray<string> =>
  checks.filter((check) => check.state === state).map((check) => check.name)

const requiredCheckProblems = (
  checks: ReadonlyArray<RequiredCheck>,
): ReadonlyArray<MergeProblem> => {
  const failedChecks = namesOfChecksIn(checks, "failure")
  const pendingChecks = namesOfChecksIn(checks, "pending")
  return [
    ...(failedChecks.length > 0
      ? [{ _tag: "RequiredChecksFailed", checks: failedChecks } as const]
      : []),
    ...(pendingChecks.length > 0
      ? [{ _tag: "RequiredChecksPending", checks: pendingChecks } as const]
      : []),
  ]
}

const reviewProblems = (facts: PullRequestFacts): ReadonlyArray<MergeProblem> => {
  const reviewsAskingForChanges = facts.latestReviews.filter(
    (review) => review.verdict === "changes-requested",
  )
  if (reviewsAskingForChanges.length === 0) return []
  return [
    {
      _tag: "ChangesRequested",
      comments: reviewsAskingForChanges.flatMap((review) => review.comments),
    },
  ]
}

const discussionProblems = (facts: PullRequestFacts): ReadonlyArray<MergeProblem> =>
  facts.openDiscussions.length === 0
    ? []
    : [{ _tag: "OpenDiscussion", discussions: facts.openDiscussions }]

/** What the PullRequestSync does next with one open PR. */
export const ReviewStep = Schema.Union([
  /** `task.failed` with the note: a person closed the PR with no merge (R8). */
  Schema.TaggedStruct("FailTask", { note: Schema.String }),
  /** `task.rework.needed`: the agent fixes the branch in a next attempt (R6). */
  Schema.TaggedStruct("SendTaskBackToAgent", { reason: ReworkReason, details: Schema.String }),
  /** The base branch moved with no conflict: the forge rebases the PR branch (R5). */
  Schema.TaggedStruct("UpdatePullRequestBranch", {}),
  /** Squash merge, then delete the branch (R4). */
  Schema.TaggedStruct("MergePullRequest", {}),
  /** Nothing to do now: a push, a check, an answer or a person is still to come. */
  Schema.TaggedStruct("WaitForChange", {}),
])
export type ReviewStep = typeof ReviewStep.Type

/** The note of `task.failed` when a person closes the PR with no merge. */
export const PULL_REQUEST_CLOSED_NOTE = "PR closed with no merge"

/**
 * The PullRequestSync's next step for the problems of one open PR. The first that applies wins:
 * 1. A closed PR fails the task.
 * 2. A conflict, a failed required check or a review that asks for changes sends the task back
 *    to the agent. The reason is the first of these; the details hold all of them.
 * 3. A PR behind its base branch gets its branch updated.
 * 4. An old head, a pending check, an open discussion or `review.merge: manual` waits.
 * 5. No problem: merge.
 * The PullRequestSync fails the task in place of step 2 after `MAX_REWORK_ROUNDS`.
 */
export const nextReviewStep = (
  problems: ReadonlyArray<MergeProblem>,
  mergeMode: MergeMode,
): ReviewStep => {
  if (problems.some((problem) => problem._tag === "PullRequestClosed")) {
    return { _tag: "FailTask", note: PULL_REQUEST_CLOSED_NOTE }
  }
  const reasonsToSendBack = problems.flatMap(reworkReasonAndDetailsOf)
  const firstReasonToSendBack = reasonsToSendBack[0]
  if (firstReasonToSendBack !== undefined) {
    return {
      _tag: "SendTaskBackToAgent",
      reason: firstReasonToSendBack.reason,
      details: reasonsToSendBack.map((reasonToSendBack) => reasonToSendBack.details).join("\n\n"),
    }
  }
  if (problems.some((problem) => problem._tag === "BehindBaseBranch")) {
    return { _tag: "UpdatePullRequestBranch" }
  }
  if (problems.length > 0 || mergeMode === "manual") return { _tag: "WaitForChange" }
  return { _tag: "MergePullRequest" }
}

/** The whole `details` of a rework request when the conflict is its only problem. */
export const MERGE_CONFLICT_DETAILS = "The PR conflicts with its base branch."

const reworkReasonAndDetailsOf = (
  problem: MergeProblem,
): ReadonlyArray<{ readonly reason: ReworkReason; readonly details: string }> => {
  switch (problem._tag) {
    case "MergeConflict":
      return [{ reason: "conflict", details: MERGE_CONFLICT_DETAILS }]
    case "RequiredChecksFailed":
      return [{ reason: "checks-failed", details: `Failed checks: ${problem.checks.join(", ")}` }]
    case "ChangesRequested":
      return [
        {
          reason: "changes-requested",
          details: ["A reviewer asks for changes:", ...problem.comments].join("\n"),
        },
      ]
    default:
      return []
  }
}
