import {
  FolderUse,
  MergedCodeStatus,
  ProjectAppearance,
  ProjectCommands,
  ProjectCommandsState,
  ProjectId,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Step 4: project (slice 3 part 1).

/** Where the project is on the forge. No secret. */
export const ProjectForge = Schema.Struct({
  provider: Schema.Literals(["gitea", "github"]),
  /** `owner/name` on the forge. */
  repo: Schema.String,
  /** The page of the repo in the forge web UI, when the repo exists. */
  webUrl: Schema.optionalKey(Schema.String),
  /** The branch that init pushed. */
  branch: Schema.String,
  /** False when init stopped before the push: run `agent-os init` again to finish. */
  pushed: Schema.Boolean,
})

export const ProjectSummary = Schema.Struct({
  id: ProjectId,
  name: Schema.String,
  path: Schema.String,
  forge: Schema.optionalKey(ProjectForge),
  /** `missing`: the repo was moved or deleted. Run `agent-os projects forget <id>`. */
  status: Schema.Literals(["ok", "missing"]),
  /** Not set until the user picks an icon and a color. */
  appearance: Schema.optionalKey(ProjectAppearance),
})

/**
 * `project.init`: the forge repo name is taken. Not an `ApiError`, because the CLI needs the
 * fields: it asks the user for another name, with `suggested` as the default, and calls
 * `project.init` again with `name`. Nothing was written before this error.
 */
export class ForgeRepoNameTaken extends Schema.TaggedError<ForgeRepoNameTaken>()(
  "ForgeRepoNameTaken",
  {
    /** `owner/name` that is taken. */
    repo: Schema.String,
    webUrl: Schema.String,
    /** A free name, checked on the forge. */
    suggested: Schema.String,
  },
) {}

export const ProjectRpcs = RpcGroup.make(
  /**
   * `agent-os init [--name <name>] [--forge-repo <name>] [--yes]`. `path` is the CLI's working folder,
   * made absolute by the CLI. Errors: `ApiError` with `code` = the daemon error tag.
   */
  Rpc.make("project.init", {
    payload: {
      path: Schema.String,
      name: Schema.optionalKey(Schema.String),
      forgeRepo: Schema.optionalKey(Schema.String),
      /** The GUI's "Add a project": the icon and color, saved with the new project. */
      appearance: Schema.optionalKey(ProjectAppearance),
      /**
       * The GUI's "Add a project" with a plain folder: Agent OS makes it a git repository first,
       * with a first commit of its files but not of files that look like secrets.
       */
      makeRepositoryAndFirstCommitIfMissing: Schema.optionalKey(Schema.Boolean),
    },
    success: ProjectSummary,
    error: Schema.Union([ForgeRepoNameTaken, ApiError]),
  }),
  /**
   * The GUI's "Add a project": what `project.init` with `makeRepositoryAndFirstCommitIfMissing`
   * would do with the folder at `path`. Reads only.
   */
  Rpc.make("project.folderUse", {
    payload: { path: Schema.String },
    success: FolderUse,
    error: ApiError,
  }),
  /** `agent-os projects`. */
  Rpc.make("project.list", { success: Schema.Array(ProjectSummary), error: ApiError }),
  /**
   * `agent-os projects forget <id>`: removes the project record and all its Core state
   * (requirements, tasks, discussions, history) on this device. Nothing in the repo or forge.
   */
  Rpc.make("project.forget", { payload: { id: ProjectId }, error: ApiError }),
  /** The GUI: sets the icon and the color that the sidebar shows for a project. */
  Rpc.make("project.setAppearance", {
    payload: { project: ProjectId, appearance: ProjectAppearance },
    error: ApiError,
  }),
  /**
   * The GUI's Tasks tab: moves the open branch of the user's folder forward to the merged code, as
   * the daemon does when a task is done, and gives the status after it. It never overwrites a file
   * with changes that are not committed: then it changes nothing and says `GitDidNotMoveFolder`.
   */
  Rpc.make("project.getMergedCode", {
    payload: { project: ProjectId },
    success: MergedCodeStatus,
    error: ApiError,
  }),
  /**
   * The GUI: the install command and the checks that Agent OS runs for each task, or, until the
   * user confirmed them, the ones it found in the project's files.
   */
  Rpc.make("project.commands", {
    payload: { project: ProjectId },
    success: ProjectCommandsState,
    error: ApiError,
  }),
  /** The user's yes to exactly these commands. It replaces the commands confirmed before. */
  Rpc.make("project.confirmCommands", {
    payload: { project: ProjectId, commands: ProjectCommands },
    error: ApiError,
  }),
)
