import { Context, type Effect, type Option, type Redacted, Schema } from "effect"

export class GitError extends Schema.TaggedError<GitError>()("GitError", {
  command: Schema.String,
  exitCode: Schema.Int,
  stderr: Schema.String,
}) {}

/** The forge refused a push because it is not a fast-forward. We never force-push. */
export class PushRejected extends Schema.TaggedError<PushRejected>()("PushRejected", {
  url: Schema.String,
  ref: Schema.String,
}) {}

/**
 * HTTP credentials for one git call to the forge. The live Layer gives them to git through
 * environment variables (`GIT_CONFIG_COUNT`, `http.extraHeader`), never in the remote URL,
 * a command argument or `.git/config`, so the token is not in `ps`, the shell history or the repo.
 */
export interface GitHttpAuth {
  readonly username: string
  readonly password: Redacted.Redacted<string>
}

/**
 * The name of the copy of a forge branch in the user's repo, such as `agent-os/forge/main`; the
 * full ref is `refs/agent-os/forge/main`. Everything that Agent OS keeps in the repo is under
 * `refs/agent-os/`: git does not list it as a remote or a branch, and no `git fetch` of the user,
 * or of an editor, asks the forge for it.
 */
export const forgeBranchInRepository = (branch: string) => `agent-os/forge/${branch}`

/** Files that still have the marks of a merge conflict (`<<<<<<<`). */
export class ConflictNotResolved extends Schema.TaggedError<ConflictNotResolved>()(
  "ConflictNotResolved",
  { files: Schema.Array(Schema.String), reason: Schema.String },
) {}

/** Files with work that is not committed, which `Git.moveOpenBranchForward` would overwrite. */
export class FilesInTheWay extends Schema.TaggedError<FilesInTheWay>()("FilesInTheWay", {
  files: Schema.Array(Schema.String),
  reason: Schema.String,
}) {}

/** One commit of `base..HEAD`. */
export interface GitCommit {
  readonly sha: string
  readonly subject: string
}

/**
 * New files that a commit by Agent OS leaves out, at any depth: they often hold keys or passwords,
 * which must not go to the forge.
 */
export const SECRET_FILE_PATTERNS = [
  ".env",
  ".env.*",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "*.keystore",
  "id_rsa*",
  "id_ed25519*",
  "id_ecdsa*",
  ".npmrc",
  ".netrc",
  "credentials.json",
] as const

/** The most files that a first commit takes: more means the home folder, or dependencies. */
export const FIRST_COMMIT_FILE_LIMIT = 20_000

/**
 * The folder holds other git repositories. A commit would keep each one as a broken link, without
 * its files, so the folder does not become a repository. Nothing was written.
 */
export class FolderHoldsRepositories extends Schema.TaggedError<FolderHoldsRepositories>()(
  "FolderHoldsRepositories",
  { folder: Schema.String, repositories: Schema.Array(Schema.String), reason: Schema.String },
) {}

/** The folder has more than `FIRST_COMMIT_FILE_LIMIT` files to commit. Nothing was written. */
export class FolderTooBigForFirstCommit extends Schema.TaggedError<FolderTooBigForFirstCommit>()(
  "FolderTooBigForFirstCommit",
  { folder: Schema.String, fileLimit: Schema.Int, reason: Schema.String },
) {}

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
     * The check that `makeRepositoryWithFirstCommit` runs before it writes: it lists the files
     * that the first commit would hold, with a git folder in a temp folder, and writes nothing in
     * `folder`. Fails when the folder holds repositories or more than `FIRST_COMMIT_FILE_LIMIT` files.
     */
    readonly checkFolderCanBecomeRepository: (
      folder: string,
    ) => Effect.Effect<void, GitError | FolderHoldsRepositories | FolderTooBigForFirstCommit>
    /**
     * The GUI's "Add a project" with a plain folder: `git init` on branch `main`, then a first
     * commit of the folder's files. `.gitignore` is followed, and files that look like secrets
     * (`SECRET_FILE_PATTERNS`) stay out. With no git name and email set, the commit is by Agent OS;
     * it is never signed. Before it writes, it lists the files to commit, outside the folder: a
     * folder that holds repositories, or more than `FIRST_COMMIT_FILE_LIMIT` files, stays as it is.
     * Safe to run again on a repo with no commit: a stop between the init and the commit goes on.
     */
    readonly makeRepositoryWithFirstCommit: (
      folder: string,
    ) => Effect.Effect<void, GitError | FolderHoldsRepositories | FolderTooBigForFirstCommit>
    /** `None` when the repo has no commit yet. */
    readonly headCommit: (repo: string) => Effect.Effect<Option.Option<string>, GitError>
    /** The branch that HEAD points to. `None` when HEAD is detached. */
    readonly currentBranch: (repo: string) => Effect.Effect<Option.Option<string>, GitError>
    /** The fetch URL of a remote. `None` when the remote does not exist. */
    readonly remoteUrl: (
      repo: string,
      name: string,
    ) => Effect.Effect<Option.Option<string>, GitError>
    /** Removes the remote and its remote-tracking refs. A missing remote is not an error. */
    readonly removeRemote: (repo: string, name: string) => Effect.Effect<void, GitError>
    /**
     * Saves the ID of the project in the repo, as the ref `refs/agent-os/projects/<id>`. It moves
     * with the folder, so a moved repo finds its project again. The ref points to an empty file and
     * not to a commit, so `git log` does not show it. A second time changes nothing.
     */
    readonly saveProjectId: (repo: string, id: string) => Effect.Effect<void, GitError>
    /** The project IDs that `saveProjectId` saved. More than one after `projects forget` and a new init. */
    readonly savedProjectIds: (repo: string) => Effect.Effect<ReadonlyArray<string>, GitError>
    /** Deletes every ref under `refs/agent-os/`. The user's branches, tags and remotes stay. */
    readonly deleteRefsOfAgentOs: (repo: string) => Effect.Effect<void, GitError>
    /** Forgets the work trees of `repo` whose folders are gone (`git worktree prune`). */
    readonly pruneWorktrees: (repo: string) => Effect.Effect<void, GitError>
    /**
     * Pushes refspecs to the forge repo at `url`; the user's repo gets no remote. Never with `--force`: a refspec with `+` is a defect.
     * A non-fast-forward fails with `PushRejected`, so a push never removes commits on the forge.
     * `Skip` the git hooks when an agent worked in the repository: it may have changed them, and the
     * daemon has more access than the agent.
     */
    readonly push: (input: {
      readonly repo: string
      readonly url: string
      readonly refspecs: ReadonlyArray<string>
      readonly auth: GitHttpAuth | undefined
      readonly gitHooks: "Run" | "Skip"
    }) => Effect.Effect<void, GitError | PushRejected>
    /**
     * Fetches one branch from the forge repo at `url` into `forgeBranchInRepository` (no tags) and
     * returns its commit. While another git process holds the ref, it tries again for about 3 seconds.
     */
    readonly fetch: (input: {
      readonly repo: string
      readonly url: string
      readonly branch: string
      readonly auth: GitHttpAuth | undefined
    }) => Effect.Effect<string, GitError>
    /**
     * `git worktree add -B <branch> <path> <from>`: a work tree of `repo` at `path` on `branch`,
     * which is created or moved to the commit `from`. The user's own work tree is not touched.
     */
    readonly addWorktree: (input: {
      readonly repo: string
      readonly path: string
      readonly branch: string
      readonly from: string
    }) => Effect.Effect<void, GitError>
    /**
     * Removes the work tree at `path` with its changes, then prunes stale entries. The branch
     * stays. A path that is not a work tree of `repo` is not an error.
     */
    readonly removeWorktree: (repo: string, path: string) => Effect.Effect<void, GitError>
    /**
     * Deletes this device's copies of a branch: the local branch and the copy of the
     * forge's branch (`forgeBranchInRepository`). The branch on the forge stays. A missing copy is not an
     * error. A branch that a work tree has checked out is a `GitError`.
     */
    readonly deleteLocalCopiesOfBranch: (input: {
      readonly repo: string
      readonly branch: string
    }) => Effect.Effect<void, GitError>
    /**
     * Commits every change in the work tree that `.gitignore` does not leave out, and ends a merge
     * that was started. With nothing to commit it does nothing. A new file that looks like a
     * secret (`SECRET_FILE_PATTERNS`, but not `.env.example`) stays out, and its path is given. Runs no git hook: see `push`.
     * A conflict that is not resolved, or a git repository inside the work tree, makes it fail, and
     * nothing is committed.
     * With no git name and email set, the commit is by Agent OS; it is never signed.
     */
    readonly commitAllChanges: (input: {
      readonly worktree: string
      readonly message: string
    }) => Effect.Effect<
      { readonly secretsLeftOut: ReadonlyArray<string> },
      GitError | ConflictNotResolved | FolderHoldsRepositories
    >
    /**
     * Merges `commit` into the branch of the work tree and does not commit (`git merge --no-commit
     * --no-ff`): `commitAllChanges` ends the merge. Gives the files with a conflict. With nothing
     * to merge it does nothing. Runs no git hook.
     */
    readonly mergeWithoutCommit: (input: {
      readonly worktree: string
      readonly commit: string
    }) => Effect.Effect<{ readonly filesInConflict: ReadonlyArray<string> }, GitError>
    /** A merge was started in the work tree, and no commit has ended it yet. */
    readonly mergeWasStarted: (worktree: string) => Effect.Effect<boolean, GitError>
    /** The files in the work tree that git does not track or ignore. */
    readonly newFiles: (worktree: string) => Effect.Effect<ReadonlyArray<string>, GitError>
    /**
     * Undoes what a command changed in the work tree: tracked files are again as they are staged (so
     * a merge that was started stays), and new files go, but not `newFilesToKeep` and not files that
     * git ignores.
     */
    readonly undoChangesNotStaged: (input: {
      readonly worktree: string
      readonly newFilesToKeep: ReadonlyArray<string>
    }) => Effect.Effect<void, GitError>
    /** No change, staged or not, and no file that git does not track or ignore. */
    readonly isClean: (worktree: string) => Effect.Effect<boolean, GitError>
    /** The paths that `HEAD` adds, changes or deletes against `base`; a rename gives both paths. */
    readonly diffNames: (
      worktree: string,
      base: string,
    ) => Effect.Effect<ReadonlyArray<string>, GitError>
    /** The best common ancestor of two commits (`git merge-base`). */
    readonly mergeBase: (repo: string, a: string, b: string) => Effect.Effect<string, GitError>
    /** How many commits only `HEAD` has, and how many only `commit` has. */
    readonly countCommitsApart: (
      repo: string,
      commit: string,
    ) => Effect.Effect<{ readonly onlyInHead: number; readonly onlyInCommit: number }, GitError>
    /**
     * Moves the open branch and its files forward to `commit` (`git merge --ff-only`). Changes that
     * are not committed stay. If `commit` writes a file that has such changes, or that git does not
     * track or ignores, nothing changes and it fails with `FilesInTheWay`. Runs no git hook: the
     * new code may have changed them.
     */
    readonly moveOpenBranchForward: (
      repo: string,
      commit: string,
    ) => Effect.Effect<void, GitError | FilesInTheWay>
    /** The commits of `base..HEAD`, oldest first. */
    readonly log: (
      worktree: string,
      base: string,
    ) => Effect.Effect<ReadonlyArray<GitCommit>, GitError>
    /** The commit of a branch of the forge repo at `url` (`git ls-remote`). `None` when the branch is not there. */
    readonly remoteHead: (input: {
      readonly repo: string
      readonly url: string
      readonly branch: string
      readonly auth: GitHttpAuth | undefined
    }) => Effect.Effect<Option.Option<string>, GitError>
  }
>()("@agent-os/daemon/git/Git") {}
