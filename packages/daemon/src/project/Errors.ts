import { Schema } from "effect"

/**
 * Errors of `agent-os init` and the project list (slice 3). Each one says what the user can do
 * next. The RPC edge maps them to `ApiError` with `code` = the tag, as the forge errors are.
 */

/** The folder is not inside a git work tree. Run `git init` first, or `cd` into the repo. */
export class NotAGitRepo extends Schema.TaggedError<NotAGitRepo>()("NotAGitRepo", {
  path: Schema.String,
}) {}

/**
 * "Add a project" chose a plain folder that is inside another repository: making a second
 * repository in it would hide its files from the outer one. Nothing was written.
 */
export class FolderInsideRepository extends Schema.TaggedError<FolderInsideRepository>()(
  "FolderInsideRepository",
  { folder: Schema.String, repository: Schema.String, reason: Schema.String },
) {}

/** The repo has no commit. Agents need a base commit, and an empty push has nothing to send. */
export class NoCommits extends Schema.TaggedError<NoCommits>()("NoCommits", {
  path: Schema.String,
}) {}

/** HEAD is detached, so there is no branch to push. Check out a branch first. */
export class DetachedHead extends Schema.TaggedError<DetachedHead>()("DetachedHead", {
  path: Schema.String,
}) {}

/**
 * A forge repo with this name exists and the user did not choose it. Nothing was written,
 * here or on the forge. `suggested` is a free name (`<name>-2`, `<name>-3`, ...), checked with
 * `ForgeApi.getRepo`. The CLI asks the user for a name, with `suggested` as the default; in a
 * script it fails and prints `--name <suggested>`, or takes it with `--yes`.
 * `--forge-repo <name>` uses the existing repo instead.
 */
export class ForgeRepoNameTaken extends Schema.TaggedError<ForgeRepoNameTaken>()(
  "ForgeRepoNameTaken",
  { repo: Schema.String, webUrl: Schema.String, suggested: Schema.String },
) {}

/**
 * `init` with `--name` or `--forge-repo` in a repo that is already a project, and the values
 * differ from its record. Init never renames a project or moves it to another forge repo.
 */
export class ProjectAlreadyInitialized extends Schema.TaggedError<ProjectAlreadyInitialized>()(
  "ProjectAlreadyInitialized",
  { project: Schema.String, projectName: Schema.String, forgeRepo: Schema.String },
) {}

/** The app of the project runs already. One run for each project at a time: stop it first. */
export class AppAlreadyRunning extends Schema.TaggedError<AppAlreadyRunning>()(
  "AppAlreadyRunning",
  {
    project: Schema.String,
  },
) {}

/** The project has no confirmed command to start its app. The Run button confirms one first. */
export class NoConfirmedAppRunCommand extends Schema.TaggedError<NoConfirmedAppRunCommand>()(
  "NoConfirmedAppRunCommand",
  { project: Schema.String },
) {}
