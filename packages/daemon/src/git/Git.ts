import { Context, type Effect, Schema } from "effect"

export class GitError extends Schema.TaggedError<GitError>()("GitError", {
  command: Schema.String,
  exitCode: Schema.Number,
  stderr: Schema.String,
}) {}

export interface Worktree {
  readonly path: string
  readonly branch: string
}

/** Port for local git work. Adapter: the git CLI. */
export class Git extends Context.Service<
  Git,
  {
    readonly isRepo: (path: string) => Effect.Effect<boolean>
    readonly headCommit: (repo: string) => Effect.Effect<string, GitError>
    /** Each attempt runs in its own worktree on branch `agent-os/<task>/<attempt>`. */
    readonly addWorktree: (input: {
      readonly repo: string
      readonly branch: string
      readonly from: string
      readonly path: string
    }) => Effect.Effect<Worktree, GitError>
    readonly removeWorktree: (repo: string, path: string) => Effect.Effect<void, GitError>
    readonly commitsSince: (
      worktree: string,
      base: string,
    ) => Effect.Effect<ReadonlyArray<string>, GitError>
    readonly changedFiles: (
      worktree: string,
      base: string,
    ) => Effect.Effect<ReadonlyArray<string>, GitError>
    readonly push: (repo: string, refspec: string, remote: string) => Effect.Effect<void, GitError>
  }
>()("@agent-os/daemon/git/Git") {}
