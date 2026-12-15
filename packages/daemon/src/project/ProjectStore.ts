import { ProjectId } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"
import type { ProjectStoreError } from "./Errors.ts"

/** The name of the git remote that `agent-os init` adds. The user's `origin` is not touched. */
export const FORGE_REMOTE = "agent-os"

/**
 * Where the project is on the forge, and how far `agent-os init` got. Init saves it only after
 * the name is free (or the user chose an existing repo with `--forge-repo`), so a re-run uses
 * this repo without asking, also after a crash between "make repo" and the next save.
 */
export const ProjectForgeLink = Schema.Struct({
  provider: Schema.Literals(["gitea", "github"]),
  /** The forge URL at init time, such as `http://127.0.0.1:3330`. */
  url: Schema.String,
  owner: Schema.String,
  name: Schema.String,
  /** The branch that init pushed; the base branch for task PRs later. */
  branch: Schema.String,
  /** Set when the forge repo exists. */
  webUrl: Schema.optionalKey(Schema.String),
  /** The URL of the `agent-os` git remote. Finds the project again after the clone moved. */
  cloneUrl: Schema.optionalKey(Schema.String),
  /** Set after the first push of `branch`. Init is done when this is set. */
  pushedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
})
export type ProjectForgeLink = typeof ProjectForgeLink.Type

/**
 * `~/.agent-os/projects/<id>.json`: the local record of a project on this device. Agent OS
 * writes nothing in the repo clone. A repo finds its record by `repo`, or by the URL of its
 * `agent-os` remote after the clone moved.
 */
export const ProjectRecord = Schema.Struct({
  v: Schema.Literal(1),
  id: ProjectId,
  /** The absolute path of the repo root (the work tree). */
  repo: Schema.String,
  /** The project name: the folder name, or `--name`. Also the default forge repo name. */
  name: Schema.NonEmptyString,
  createdAt: Schema.DateTimeUtcFromString,
  forge: ProjectForgeLink,
})
export type ProjectRecord = typeof ProjectRecord.Type

/** One entry of `list`. `Missing`: the repo folder is gone (moved or deleted). */
export interface ListedProject {
  readonly _tag: "Ok" | "Missing"
  readonly record: ProjectRecord
}

/**
 * Reads and writes project records in `~/.agent-os/projects/<id>.json`. Infra. Live Layer:
 * `ProjectStoreLive`, Effect `FileSystem`. Each write calls `DeviceGuard.allowWrite` and is
 * atomic (temp file, then rename), so a crash never leaves half a file.
 */
export class ProjectStore extends Context.Service<
  ProjectStore,
  {
    /** Writes `~/.agent-os/projects/<id>.json`. */
    readonly save: (record: ProjectRecord) => Effect.Effect<void, ProjectStoreError>
    /** Deletes the record file. Nothing in the repo or on the forge. No file: no error. */
    readonly delete: (id: ProjectId) => Effect.Effect<void, ProjectStoreError>
    /** One readdir of `~/.agent-os/projects/`, then one read per record. Never scans for repos. */
    readonly list: Effect.Effect<ReadonlyArray<ListedProject>, ProjectStoreError>
  }
>()("@agent-os/daemon/project/ProjectStore") {}
