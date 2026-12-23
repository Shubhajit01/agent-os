import { Schema } from "effect"
import { findReasonsNotToMerge, type PullRequestToMerge } from "./findReasonsNotToMerge.ts"
import {
  GitHubBranchComparison,
  GitHubCommentThreads,
  GitHubPullRequest,
  GitHubReviews,
} from "./GitHubAnswers.ts"

const repository = "shubhajit01/agent-os"

const callGitHub = (...args: ReadonlyArray<string>): Promise<unknown> =>
  Bun.$`gh api ${args}`.quiet().json()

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
  (await Bun.$`bunx --bun commitlint < ${Buffer.from(title)}`.quiet().nothrow()).exitCode === 0

const readAllReviews = async (pullRequestPath: string): Promise<GitHubReviews> => {
  const reviews: Array<GitHubReviews[number]> = []
  for (let page = 1; ; page++) {
    const reviewsOnPage = Schema.decodeUnknownSync(GitHubReviews)(
      await callGitHub(`${pullRequestPath}/reviews?per_page=100&page=${page}`),
    )
    reviews.push(...reviewsOnPage)
    if (reviewsOnPage.length < 100) return reviews
  }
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
  const [
    reviews,
    unresolvedCommentThreads,
    commitsMissingFromMain,
    titleFollowsConventionalCommits,
  ] = await Promise.all([
    readAllReviews(pullRequestPath),
    countUnresolvedCommentThreads(pullRequestPath),
    countCommitsMissingFromMain(pullRequest.head.sha),
    followsConventionalCommits(pullRequest.title),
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
    reviews: reviews.map((review) => ({
      body: review.body,
      reviewedCommit: review.commit_id,
      isByRepositoryOwner: review.author_association === "OWNER",
    })),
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

const pullRequestNumber = Bun.argv[2]
if (pullRequestNumber === undefined || !/^\d+$/.test(pullRequestNumber)) {
  console.error("Use: bun run merge-accepted-pull-request <pull request number>")
  process.exit(1)
}

const pullRequestPath = `repos/${repository}/pulls/${pullRequestNumber}`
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
