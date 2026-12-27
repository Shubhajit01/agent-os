import type { ReviewChoice } from "./chooseReview.ts"

/** The words that a reviewer can write after `Verdict: ` on the first line of a review. */
const verdicts = ["ACCEPT", "ACCEPT AFTER FIXES", "CHANGES REQUESTED", "ASK SHUBHAJIT"] as const
export type Verdict = (typeof verdicts)[number]

export interface SubmittedReview {
  readonly body: string
  readonly reviewedCommit: string
  readonly isByRepositoryOwner: boolean
}

export interface PullRequestToMerge {
  readonly isOpen: boolean
  readonly isDraft: boolean
  readonly baseBranch: string
  readonly latestCommit: string
  readonly latestCommitPassedChecks: boolean
  readonly reviewChoice: ReviewChoice
  readonly commitsSinceLatestVerdictAreOnlyCleanMergesOfMain: boolean
  readonly hasMergeConflict: boolean
  readonly commitsMissingFromMain: number
  readonly unresolvedCommentThreads: number
  readonly titleFollowsConventionalCommits: boolean
  /** Oldest first, as GitHub returns them. */
  readonly reviews: ReadonlyArray<SubmittedReview>
}

export const readVerdict = (reviewBody: string): Verdict | undefined => {
  const firstLine = reviewBody.split("\n", 1)[0]?.trim()
  return verdicts.find((verdict) => firstLine === `Verdict: ${verdict}`)
}

export const findLatestReviewWithVerdict = (
  reviews: ReadonlyArray<SubmittedReview>,
): SubmittedReview | undefined =>
  reviews
    .filter((review) => review.isByRepositoryOwner && readVerdict(review.body) !== undefined)
    .at(-1)

const findReasonInLatestVerdict = (pullRequest: PullRequestToMerge): string | undefined => {
  const review = findLatestReviewWithVerdict(pullRequest.reviews)
  if (review === undefined)
    return pullRequest.reviewChoice === "no reviewer" ? undefined : "no review has a verdict"
  const verdict = readVerdict(review.body)
  if (verdict === "ACCEPT AFTER FIXES") return undefined
  if (verdict !== "ACCEPT") return `the latest verdict is ${verdict}`
  if (
    review.reviewedCommit !== pullRequest.latestCommit &&
    !pullRequest.commitsSinceLatestVerdictAreOnlyCleanMergesOfMain
  )
    return "there are commits after the accepted one: ask for a new review"
  return undefined
}

/** An empty list means that the pull request can merge. */
export const findReasonsNotToMerge = (pullRequest: PullRequestToMerge): ReadonlyArray<string> => {
  const reasons: Array<string> = []
  if (!pullRequest.isOpen) reasons.push("the pull request is not open")
  if (pullRequest.isDraft) reasons.push("the pull request is a draft")
  if (pullRequest.baseBranch !== "main")
    reasons.push(`the base branch is ${pullRequest.baseBranch}, not main: merge that one first`)
  if (pullRequest.hasMergeConflict) reasons.push("there is a merge conflict with main")
  if (pullRequest.commitsMissingFromMain > 0)
    reasons.push(
      `main has ${pullRequest.commitsMissingFromMain} commits that the branch does not have: merge main into the branch`,
    )
  if (pullRequest.unresolvedCommentThreads > 0)
    reasons.push(`${pullRequest.unresolvedCommentThreads} comment threads are not resolved`)
  if (!pullRequest.titleFollowsConventionalCommits)
    reasons.push("commitlint does not accept the title")
  if (!pullRequest.latestCommitPassedChecks)
    reasons.push(
      `the checks did not pass here on ${pullRequest.latestCommit}: check it out and run bun run ci`,
    )
  const reasonInLatestVerdict = findReasonInLatestVerdict(pullRequest)
  if (reasonInLatestVerdict !== undefined) reasons.push(reasonInLatestVerdict)
  return reasons
}
