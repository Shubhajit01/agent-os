import { Context, type Effect, Schema } from "effect"

export class ForgeError extends Schema.TaggedError<ForgeError>()("ForgeError", {
  operation: Schema.String,
  reason: Schema.String,
  retryable: Schema.Boolean,
}) {}

export interface RepoRef {
  readonly owner: string
  readonly name: string
}

export interface PullRequest {
  readonly number: number
  readonly branch: string
  readonly state: "open" | "closed" | "merged"
  readonly mergeCommit: string | undefined
}

/**
 * Provider port for a forge (ADR-6, ADR-7): issues are tasks, PRs are results,
 * comments carry discussions. Adapters: fake (tests), Gitea (Phase 1), GitHub (later).
 * Every write takes an idempotency key so that a retry never makes a second copy (invariant 9).
 */
export class Forge extends Context.Service<
  Forge,
  {
    readonly provider: "gitea" | "github"
    readonly ensureRepo: (repo: RepoRef) => Effect.Effect<{ readonly cloneUrl: string }, ForgeError>
    readonly createIssue: (input: {
      readonly repo: RepoRef
      readonly title: string
      readonly body: string
      readonly idempotencyKey: string
    }) => Effect.Effect<{ readonly number: number }, ForgeError>
    readonly openPullRequest: (input: {
      readonly repo: RepoRef
      readonly branch: string
      readonly base: string
      readonly title: string
      readonly body: string
      readonly idempotencyKey: string
    }) => Effect.Effect<PullRequest, ForgeError>
    readonly comment: (input: {
      readonly repo: RepoRef
      readonly issue: number
      readonly body: string
      readonly idempotencyKey: string
    }) => Effect.Effect<void, ForgeError>
    /** Reconciliation finds a PR by the branch name, which holds the task ID and attempt. */
    readonly findPullRequestByBranch: (
      repo: RepoRef,
      branch: string,
    ) => Effect.Effect<PullRequest | undefined, ForgeError>
    readonly getPullRequest: (
      repo: RepoRef,
      number: number,
    ) => Effect.Effect<PullRequest, ForgeError>
  }
>()("@agent-os/daemon/forge/Forge") {}
