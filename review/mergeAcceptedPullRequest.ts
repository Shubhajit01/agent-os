import { findReasonsNotToMerge, type PullRequestToMerge } from "./findReasonsNotToMerge.ts"

const repository = "shubhajit01/agent-os"

interface GitHubPullRequest {
  readonly state: string
  readonly draft: boolean
  readonly title: string
  /** GitHub gives `null` while it still calculates this. */
  readonly mergeable: boolean | null
  readonly base: { readonly ref: string }
  readonly head: { readonly sha: string }
}
interface GitHubReview {
  readonly body: string
  readonly commit_id: string
  readonly author_association: string
}
interface GitHubCommentThread {
  readonly is_resolved: boolean
}

const callGitHub = async <Answer>(...args: ReadonlyArray<string>): Promise<Answer> =>
  (await Bun.$`gh api ${args}`.quiet().json()) as Answer

const readPullRequestWhenMergeabilityIsKnown = async (
  pullRequestPath: string,
): Promise<GitHubPullRequest> => {
  for (let attempt = 1; attempt <= 10; attempt++) {
    const pullRequest = await callGitHub<GitHubPullRequest>(pullRequestPath)
    if (pullRequest.mergeable !== null || pullRequest.state !== "open") return pullRequest
    await Bun.sleep(1000)
  }
  throw new Error("GitHub does not say if the pull request can merge. Try again in a minute.")
}

const followsConventionalCommits = async (title: string): Promise<boolean> =>
  (await Bun.$`bunx --bun commitlint < ${Buffer.from(title)}`.quiet().nothrow()).exitCode === 0

const readAllReviews = async (pullRequestPath: string): Promise<ReadonlyArray<GitHubReview>> => {
  const reviews: Array<GitHubReview> = []
  for (let page = 1; ; page++) {
    const reviewsOnPage = await callGitHub<ReadonlyArray<GitHubReview>>(
      `${pullRequestPath}/reviews?per_page=100&page=${page}`,
    )
    reviews.push(...reviewsOnPage)
    if (reviewsOnPage.length < 100) return reviews
  }
}

const describePullRequestToMerge = async (
  pullRequestPath: string,
  pullRequest: GitHubPullRequest,
): Promise<PullRequestToMerge> => {
  const [reviews, commentThreads, comparisonWithMain, titleFollowsConventionalCommits] =
    await Promise.all([
      readAllReviews(pullRequestPath),
      callGitHub<ReadonlyArray<GitHubCommentThread>>(`${pullRequestPath}/ccr/review_threads`),
      callGitHub<{ readonly behind_by: number }>(
        `repos/${repository}/compare/main...${pullRequest.head.sha}`,
      ),
      followsConventionalCommits(pullRequest.title),
    ])
  return {
    isOpen: pullRequest.state === "open",
    isDraft: pullRequest.draft,
    baseBranch: pullRequest.base.ref,
    latestCommit: pullRequest.head.sha,
    hasMergeConflict: pullRequest.mergeable === false,
    commitsMissingFromMain: comparisonWithMain.behind_by,
    unresolvedCommentThreads: commentThreads.filter((thread) => !thread.is_resolved).length,
    titleFollowsConventionalCommits,
    reviews: reviews.map((review) => ({
      body: review.body,
      reviewedCommit: review.commit_id,
      isByRepositoryOwner: review.author_association === "OWNER",
    })),
  }
}

const squashMergeOnlyThisCommit = (pullRequestPath: string, commit: string) =>
  callGitHub(
    "-X",
    "PUT",
    `${pullRequestPath}/merge`,
    "-f",
    "merge_method=squash",
    "-f",
    `sha=${commit}`,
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
await squashMergeOnlyThisCommit(pullRequestPath, pullRequest.head.sha)
console.log(`Merged pull request ${pullRequestNumber} at ${pullRequest.head.sha}.`)
