import { Context, type Effect, type Option, Schema } from "effect"
import type { GitHttpAuth } from "../git/index.ts"
import type { ForgeConnectionStoreError, ForgeNotConnected } from "./Errors.ts"

export class ForgeApiError extends Schema.TaggedError<ForgeApiError>()("ForgeApiError", {
  operation: Schema.String,
  reason: Schema.String,
  retryable: Schema.Boolean,
}) {}

export interface RepoRef {
  readonly owner: string
  readonly name: string
}

/** A repo on the forge. */
export interface ForgeRepo {
  readonly ref: RepoRef
  /** The URL that git pushes to and fetches from (HTTP(S); no credentials in it). */
  readonly cloneUrl: string
  /** The page of the repo in the forge web UI. */
  readonly webUrl: string
  readonly defaultBranch: string
  readonly private: boolean
  /** True when the repo has no commits. */
  readonly empty: boolean
}

/** The forge is not connected, or its saved connection cannot be read. */
export type ForgeAccessError = ForgeNotConnected | ForgeConnectionStoreError

export interface PullRequest {
  readonly number: number
  readonly branch: string
  readonly state: "open" | "closed" | "merged"
  readonly mergeCommit: string | undefined
}

/**
 * The forge's own API, used after the connection exists (slices 3 and 6). It uses the saved
 * connection (`ForgeConnectionStore`): the URL, and the token for every call. Provider port (ADR-6, ADR-7): issues are tasks, PRs are results,
 * comments carry discussions. Adapters: fake (tests), Gitea (Phase 1), GitHub (later).
 * Every write takes an idempotency key so that a retry never makes a second copy (invariant 9).
 */
export class ForgeApi extends Context.Service<
  ForgeApi,
  {
    readonly provider: "gitea" | "github"
    /** Slice 3. The repo, or `None` when it does not exist (Gitea `repoGet`). */
    readonly getRepo: (
      repo: RepoRef,
    ) => Effect.Effect<Option.Option<ForgeRepo>, ForgeApiError | ForgeAccessError>
    /**
     * Slice 3. Makes a repo owned by the token's user (Gitea `createCurrentUserRepo`), with no
     * commits, so the first push sets its content. Fails if the name is taken: `Projects.init`
     * calls `getRepo` first and decides.
     */
    readonly createRepo: (input: {
      readonly name: string
      readonly description: string
      readonly private: boolean
      readonly defaultBranch: string
    }) => Effect.Effect<ForgeRepo, ForgeApiError | ForgeAccessError>
    /**
     * Slice 3. Credentials for git over HTTP to this forge: the token user and the token.
     * Only `Git.push` and `Git` fetches use them, for one call.
     */
    readonly gitAuth: Effect.Effect<GitHttpAuth, ForgeAccessError>
    readonly createIssue: (input: {
      readonly repo: RepoRef
      readonly title: string
      readonly body: string
      readonly idempotencyKey: string
    }) => Effect.Effect<{ readonly number: number }, ForgeApiError>
    readonly openPullRequest: (input: {
      readonly repo: RepoRef
      readonly branch: string
      readonly base: string
      readonly title: string
      readonly body: string
      readonly idempotencyKey: string
    }) => Effect.Effect<PullRequest, ForgeApiError>
    readonly comment: (input: {
      readonly repo: RepoRef
      readonly issue: number
      readonly body: string
      readonly idempotencyKey: string
    }) => Effect.Effect<void, ForgeApiError>
    /** Reconciliation finds a PR by the branch name, which holds the task ID and attempt. */
    readonly findPullRequestByBranch: (
      repo: RepoRef,
      branch: string,
    ) => Effect.Effect<PullRequest | undefined, ForgeApiError>
    readonly getPullRequest: (
      repo: RepoRef,
      number: number,
    ) => Effect.Effect<PullRequest, ForgeApiError>
  }
>()("@agent-os/daemon/forge/ForgeApi") {}
