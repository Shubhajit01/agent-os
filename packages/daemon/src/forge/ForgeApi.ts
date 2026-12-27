import type { FailedCheckLog, PullRequestFacts, PullRequestText, TaskPr } from "@agent-os/domain"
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

/** The forge's part of `PullRequestFacts`. The open discussions come from the Store. */
export type PullRequestFactsFromForge = Omit<PullRequestFacts, "openDiscussions">

/** The forge is not connected, or its saved connection cannot be read. */
export type ForgeAccessError = ForgeNotConnected | ForgeConnectionStoreError

/**
 * The forge's own API, used after the connection exists (slices 3 and 6). It uses the saved
 * connection (`ForgeConnectionStore`): the URL, and the token for every call. Provider port
 * (ADR-7). The forge holds code and PRs only (docs/state.md). Adapters: fake (tests),
 * Gitea (Phase 1), GitHub (later). The PR calls are for the `PullRequestSync`
 * (docs/review.md).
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
    /**
     * The PR from `branch` into `base`, or `None` when there is none. A closed or merged PR
     * counts too: one task, one PR (invariant 4).
     */
    readonly findPullRequestByBranch: (
      repo: RepoRef,
      branches: { readonly base: string; readonly branch: string },
    ) => Effect.Effect<Option.Option<TaskPr>, ForgeApiError | ForgeAccessError>
    readonly openPullRequest: (
      repo: RepoRef,
      input: { readonly base: string; readonly branch: string; readonly text: PullRequestText },
    ) => Effect.Effect<TaskPr, ForgeApiError | ForgeAccessError>
    /**
     * What the forge says about PR `number` of `branch`: its state, heads, conflict, the
     * required checks of its base branch on its head commit, and the latest review of each
     * reviewer. When the branch is gone (deleted after a merge), `branchHead` is the PR head.
     */
    readonly readPullRequestFacts: (
      repo: RepoRef,
      pullRequest: { readonly number: number; readonly branch: string },
    ) => Effect.Effect<PullRequestFactsFromForge, ForgeApiError | ForgeAccessError>
    /**
     * The end of the CI log of each failed check in `checks` (names from `requiredChecks`) on
     * `commit`. A check whose log the forge does not have, such as one of another CI system, is
     * left out.
     */
    readonly readLogsOfFailedChecks: (
      repo: RepoRef,
      input: { readonly commit: string; readonly checks: ReadonlyArray<string> },
    ) => Effect.Effect<ReadonlyArray<FailedCheckLog>, ForgeApiError | ForgeAccessError>
    /**
     * Squash-merges the PR with `text` as the commit message and deletes its branch. The forge
     * refuses when the PR head is no longer `expectedHead`, so a late push is never merged
     * unchecked.
     */
    readonly squashMergePullRequest: (
      repo: RepoRef,
      input: {
        readonly number: number
        readonly expectedHead: string
        readonly text: PullRequestText
      },
    ) => Effect.Effect<void, ForgeApiError | ForgeAccessError>
    /**
     * Closes the PR with no merge, then adds `comment`. The branch stays. For the PR of a
     * discarded task (slice 8). Close first: when the comment fails, the next try finds the PR
     * closed and does not comment again.
     */
    readonly closePullRequest: (
      repo: RepoRef,
      input: { readonly number: number; readonly comment: string },
    ) => Effect.Effect<void, ForgeApiError | ForgeAccessError>
    /** Opens a closed PR again. The forge refuses it for a merged PR. */
    readonly reopenPullRequest: (
      repo: RepoRef,
      number: number,
    ) => Effect.Effect<void, ForgeApiError | ForgeAccessError>
    /** Rebases the PR branch on the latest commit of its base branch, on the forge. */
    readonly rebasePullRequestBranchOnBase: (
      repo: RepoRef,
      number: number,
    ) => Effect.Effect<void, ForgeApiError | ForgeAccessError>
  }
>()("@agent-os/daemon/forge/ForgeApi") {}
