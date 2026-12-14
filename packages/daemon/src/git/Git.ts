import { Context, type Effect, type Option, type Redacted, Schema } from "effect"

export class GitError extends Schema.TaggedError<GitError>()("GitError", {
  command: Schema.String,
  exitCode: Schema.Number,
  stderr: Schema.String,
}) {}

/** The remote refused a push because it is not a fast-forward. We never force-push. */
export class PushRejected extends Schema.TaggedError<PushRejected>()("PushRejected", {
  remote: Schema.String,
  ref: Schema.String,
}) {}

export interface Worktree {
  readonly path: string
  readonly branch: string
}

/**
 * HTTP credentials for one git call to the forge. The live Layer gives them to git through
 * environment variables (`GIT_CONFIG_COUNT`, `http.extraHeader`), never in the remote URL,
 * a command argument or `.git/config`, so the token is not in `ps`, the shell history or the repo.
 */
export interface GitHttpAuth {
  readonly username: string
  readonly password: Redacted.Redacted<string>
}

/** Port for local git work. Adapter: the git CLI (through Effect `ChildProcessSpawner`). */
export class Git extends Context.Service<
  Git,
  {
    readonly isRepo: (path: string) => Effect.Effect<boolean>
    /**
     * The top folder of the work tree that holds `path` (`git rev-parse --show-toplevel`).
     * `None` when `path` is not in a git work tree. `agent-os init` works from any subfolder.
     */
    readonly repoRoot: (path: string) => Effect.Effect<Option.Option<string>, GitError>
    /**
     * An absolute path inside the git dir (`git rev-parse --git-path <name>`), for example
     * `info/exclude`. Works when `.git` is a file (linked worktree, submodule). `None` when
     * `repo` is not in a git work tree. The path may not exist yet.
     */
    readonly gitPath: (repo: string, name: string) => Effect.Effect<Option.Option<string>, GitError>
    /** `None` when the repo has no commit yet. */
    readonly headCommit: (repo: string) => Effect.Effect<Option.Option<string>, GitError>
    /** The branch that HEAD points to. `None` when HEAD is detached. */
    readonly currentBranch: (repo: string) => Effect.Effect<Option.Option<string>, GitError>
    /** The fetch URL of a remote. `None` when the remote does not exist. */
    readonly remoteUrl: (
      repo: string,
      name: string,
    ) => Effect.Effect<Option.Option<string>, GitError>
    /** Adds the remote. The caller checks `remoteUrl` first; this never changes a remote. */
    readonly addRemote: (repo: string, name: string, url: string) => Effect.Effect<void, GitError>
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
    /**
     * Pushes refspecs to a remote. Never with `--force`: a refspec with `+` is a defect.
     * A non-fast-forward fails with `PushRejected`, so a push never removes commits on the forge.
     */
    readonly push: (input: {
      readonly repo: string
      readonly remote: string
      readonly refspecs: ReadonlyArray<string>
      readonly auth: GitHttpAuth | undefined
    }) => Effect.Effect<void, GitError | PushRejected>
  }
>()("@agent-os/daemon/git/Git") {}
