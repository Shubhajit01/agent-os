import { describe, expect, test } from "bun:test"
import {
  findReasonsNotToMerge,
  type PullRequestToMerge,
  type SubmittedReview,
} from "./findReasonsNotToMerge.ts"

const reviewWithVerdict = (verdict: string, reviewedCommit = "commit-2"): SubmittedReview => ({
  body: `Verdict: ${verdict}\n\nThe names are clear.`,
  reviewedCommit,
  isByRepositoryOwner: true,
})

const acceptedPullRequest: PullRequestToMerge = {
  isOpen: true,
  isDraft: false,
  baseBranch: "main",
  latestCommit: "commit-2",
  latestCommitPassedChecks: true,
  reviewChoice: "opus",
  commitsSinceLatestVerdictAreOnlyCleanMergesOfMain: false,
  hasMergeConflict: false,
  commitsMissingFromMain: 0,
  unresolvedCommentThreads: 0,
  titleFollowsConventionalCommits: true,
  reviews: [reviewWithVerdict("CHANGES REQUESTED", "commit-1"), reviewWithVerdict("ACCEPT")],
}

describe("findReasonsNotToMerge", () => {
  test("an accepted pull request can merge", () => {
    expect(findReasonsNotToMerge(acceptedPullRequest)).toEqual([])
  })

  const mergeablePullRequests: ReadonlyArray<[string, Partial<PullRequestToMerge>]> = [
    ["small and without a review", { reviewChoice: "no reviewer", reviews: [] }],
    [
      "that only merged main after the accept",
      {
        reviews: [reviewWithVerdict("ACCEPT", "commit-1")],
        commitsSinceLatestVerdictAreOnlyCleanMergesOfMain: true,
      },
    ],
    [
      "fixed after accept-after-fixes",
      { reviews: [reviewWithVerdict("ACCEPT AFTER FIXES", "commit-1")] },
    ],
  ]
  test.each(mergeablePullRequests)("a pull request %s can merge", (_state, change) => {
    expect(findReasonsNotToMerge({ ...acceptedPullRequest, ...change })).toEqual([])
  })

  const blockedPullRequests: ReadonlyArray<[string, Partial<PullRequestToMerge>, string]> = [
    ["not checked", { latestCommitPassedChecks: false }, "run bun run ci"],
    [
      "small, but with changes requested",
      { reviewChoice: "no reviewer", reviews: [reviewWithVerdict("CHANGES REQUESTED")] },
      "CHANGES REQUESTED",
    ],
    ["closed", { isOpen: false }, "not open"],
    ["draft", { isDraft: true }, "draft"],
    ["stacked on another branch", { baseBranch: "claude/below" }, "claude/below"],
    ["in conflict", { hasMergeConflict: true }, "merge conflict"],
    ["behind main", { commitsMissingFromMain: 3 }, "main has 3 commits"],
    ["with open comments", { unresolvedCommentThreads: 2 }, "2 comment threads"],
    ["with a bad title", { titleFollowsConventionalCommits: false }, "commitlint"],
    ["without a review", { reviews: [] }, "no review has a verdict"],
    [
      "changed after the accept",
      { reviews: [reviewWithVerdict("ACCEPT", "commit-1")] },
      "commits after the accepted one",
    ],
    [
      "with changes requested after an accept",
      { reviews: [reviewWithVerdict("ACCEPT"), reviewWithVerdict("CHANGES REQUESTED")] },
      "CHANGES REQUESTED",
    ],
    [
      "waiting for the owner",
      { reviews: [reviewWithVerdict("ASK SHUBHAJIT")] },
      "the latest verdict is ASK SHUBHAJIT",
    ],
    [
      "accepted by someone else",
      { reviews: [{ ...reviewWithVerdict("ACCEPT"), isByRepositoryOwner: false }] },
      "no review has a verdict",
    ],
    [
      "with a verdict that is not exact",
      { reviews: [reviewWithVerdict("ACCEPT after the rename")] },
      "no review has a verdict",
    ],
  ]
  test.each(blockedPullRequests)("a pull request %s cannot merge", (_state, change, reason) => {
    const reasons = findReasonsNotToMerge({ ...acceptedPullRequest, ...change })
    expect(reasons).toHaveLength(1)
    expect(reasons[0]).toContain(reason)
  })
})
