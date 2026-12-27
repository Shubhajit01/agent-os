import { Schema } from "effect"
import { chooseReview } from "./chooseReview.ts"
import {
  findLatestReviewWithVerdict,
  findReasonsNotToMerge,
  type PullRequestToMerge,
} from "./findReasonsNotToMerge.ts"
import {
  GitHubBranchComparison,
  GitHubCommentThreads,
  GitHubPullRequest,
  GitHubReviews,
} from "./GitHubAnswers.ts"
import { isOnlyCleanMergesOfMain } from "./isOnlyCleanMergesOfMain.ts"
import {
  callGitHub,
  pullRequestPathOf,
  readAllPages,
  readChangedFiles,
  readPullRequestNumberArgument,
  repository,
} from "./readPullRequest.ts"

const readPullRequestWhenMergeabilityIsKnown = async (
  pullRequestPath: string,
): Promise<GitHubPullRequest> => {
  for (let attempt = 1; attempt <= 10; attempt++) {
    const pullRequest = Schema.decodeUnknownSync(GitHubPullRequest)(
      await callGitHub(pullRequestPath),
    )
    if (pullRequest.mergeable !== null || pullRequest.state !== "open") return pullRequest
    await Bun.sleep(1000)
  }
  throw new Error("GitHub does not say if the pull request can merge. Try again in a minute.")
}

const followsConventionalCommits = async (title: string): Promise<boolean> =>
  (
    await Bun.$`bunx --bun commitlint < ${Buffer.from(title)}`
      .cwd(`${import.meta.dir}/..`)
      .quiet()
      .nothrow()
  ).exitCode === 0

const commitPassedChecks = async (commit: string): Promise<boolean> => {
  const gitFolder = (await Bun.$`git rev-parse --git-common-dir`.quiet().text()).trim()
  const checkedCommits = Bun.file(`${gitFolder}/agent-os-checked-commits`)
  if (!(await checkedCommits.exists())) return false
  return (await checkedCommits.text()).split("\n").includes(commit)
}

const countUnresolvedCommentThreads = async (pullRequestPath: string): Promise<number> => {
  const commentThreads = Schema.decodeUnknownSync(GitHubCommentThreads)(
    await callGitHub(`${pullRequestPath}/ccr/review_threads`),
  )
  return commentThreads.filter((thread) => !thread.resolved).length
}

const countCommitsMissingFromMain = async (commit: string): Promise<number> => {
  const comparisonWithMain = Schema.decodeUnknownSync(GitHubBranchComparison)(
    await callGitHub(`repos/${repository}/compare/main...${commit}`),
  )
  return comparisonWithMain.behind_by
}

const describePullRequestToMerge = async (
  pullRequestPath: string,
  pullRequest: GitHubPullRequest,
): Promise<PullRequestToMerge> => {
  await Bun.$`git fetch --quiet origin main`.quiet().nothrow()
  const reviews = (await readAllPages(`${pullRequestPath}/reviews`, GitHubReviews)).map(
    (review) => ({
      body: review.body,
      reviewedCommit: review.commit_id,
      isByRepositoryOwner: review.author_association === "OWNER",
    }),
  )
  const latestReview = findLatestReviewWithVerdict(reviews)
  const [
    unresolvedCommentThreads,
    commitsMissingFromMain,
    titleFollowsConventionalCommits,
    changedFiles,
    latestCommitPassedChecks,
    commitsSinceLatestVerdictAreOnlyCleanMergesOfMain,
  ] = await Promise.all([
    countUnresolvedCommentThreads(pullRequestPath),
    countCommitsMissingFromMain(pullRequest.head.sha),
    followsConventionalCommits(pullRequest.title),
    readChangedFiles(pullRequestPath),
    commitPassedChecks(pullRequest.head.sha),
    latestReview === undefined
      ? false
      : isOnlyCleanMergesOfMain(".", latestReview.reviewedCommit, pullRequest.head.sha),
  ])
  return {
    isOpen: pullRequest.state === "open",
    isDraft: pullRequest.draft,
    baseBranch: pullRequest.base.ref,
    latestCommit: pullRequest.head.sha,
    hasMergeConflict: pullRequest.mergeable === false,
    commitsMissingFromMain,
    unresolvedCommentThreads,
    titleFollowsConventionalCommits,
    reviews,
    reviewChoice: chooseReview(changedFiles),
    latestCommitPassedChecks,
    commitsSinceLatestVerdictAreOnlyCleanMergesOfMain,
  }
}

const squashMergeOnlyThisCommit = (pullRequestPath: string, commit: string, commitTitle: string) =>
  callGitHub(
    "-X",
    "PUT",
    `${pullRequestPath}/merge`,
    "-f",
    "merge_method=squash",
    "-f",
    `sha=${commit}`,
    "-f",
    `commit_title=${commitTitle}`,
  )

const pullRequestNumber = readPullRequestNumberArgument("merge-accepted-pull-request")
const pullRequestPath = pullRequestPathOf(pullRequestNumber)
const pullRequest = await readPullRequestWhenMergeabilityIsKnown(pullRequestPath)
const reasonsNotToMerge = findReasonsNotToMerge(
  await describePullRequestToMerge(pullRequestPath, pullRequest),
)
if (reasonsNotToMerge.length > 0) {
  console.error(`Pull request ${pullRequestNumber} does not merge:`)
  for (const reason of reasonsNotToMerge) console.error(`- ${reason}`)
  process.exit(1)
}
await squashMergeOnlyThisCommit(
  pullRequestPath,
  pullRequest.head.sha,
  `${pullRequest.title} (#${pullRequestNumber})`,
)
console.log(`Merged pull request ${pullRequestNumber} at ${pullRequest.head.sha}.`)
