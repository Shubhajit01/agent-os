import { Schema } from "effect"

/** The parts of GitHub's answers that the merge command reads. Field names are GitHub's. */
export const GitHubPullRequest = Schema.Struct({
  state: Schema.String,
  draft: Schema.Boolean,
  title: Schema.String,
  /** GitHub gives `null` while it still calculates this. */
  mergeable: Schema.NullOr(Schema.Boolean),
  base: Schema.Struct({ ref: Schema.String }),
  head: Schema.Struct({ sha: Schema.String }),
})
export type GitHubPullRequest = typeof GitHubPullRequest.Type

export const GitHubReviews = Schema.Array(
  Schema.Struct({
    body: Schema.String,
    commit_id: Schema.String,
    author_association: Schema.String,
  }),
)
export type GitHubReviews = typeof GitHubReviews.Type

export const GitHubCommentThreads = Schema.Array(Schema.Struct({ resolved: Schema.Boolean }))

export const GitHubBranchComparison = Schema.Struct({ behind_by: Schema.Int })

export const GitHubChangedFiles = Schema.Array(
  Schema.Struct({
    filename: Schema.String,
    previous_filename: Schema.optionalKey(Schema.String),
    changes: Schema.Int,
  }),
)
