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

/**
 * The forge's own API, used after the connection exists (slices 3 and 6). It uses the saved
 * connection (`ForgeConnectionStore`): the URL, and the token for every call. Provider port
 * (ADR-7). The forge holds code and PRs only (docs/core-state.md). Adapters: fake (tests),
 * Gitea (Phase 1), GitHub (later). PR calls come with slice 6, the first slice that calls them.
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
  }
>()("@agent-os/daemon/forge/ForgeApi") {}
