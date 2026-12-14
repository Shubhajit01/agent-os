import { ProjectId } from "@agent-os/domain"
import { Context, type Effect, type Option, Schema } from "effect"
import type { ProjectStoreError } from "./Errors.ts"

/** The name of the git remote that `agent-os init` adds. The user's `origin` is not touched. */
export const FORGE_REMOTE = "agent-os"

/** The file in `<repo>/.agent-os/` that holds the project record. Git-excluded. */
export const PROJECT_FILE = "project.json"

/** Where the project is on the forge, and how far `agent-os init` got. */
export const ProjectForgeLink = Schema.Struct({
  provider: Schema.Literals(["gitea", "github"]),
  /** The forge URL at init time, such as `http://127.0.0.1:3330`. */
  url: Schema.String,
  owner: Schema.String,
  name: Schema.String,
  /** The branch that init pushed; the base branch for task PRs later. */
  branch: Schema.String,
  /**
   * True when the user chose an existing repo (`--forge-repo`), or init made it. A re-run of
   * init uses this repo again without asking. Set before the repo is made, so a crash between
   * "make repo" and "save" does not make init refuse its own repo.
   */
  chosen: Schema.Boolean,
  /** Set when the forge repo exists. */
  webUrl: Schema.optionalKey(Schema.String),
  /** Set after the first push of `branch`. Init is done when this is set. */
  pushedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
})
export type ProjectForgeLink = typeof ProjectForgeLink.Type

/**
 * `<repo>/.agent-os/project.json`: the local record of a project on this device.
 *
 * Part 1 of slice 3: this file is where the project ID lives. Part 2 (the signed ledger) puts
 * the durable identity in the manifest on `refs/agent-os/state`; then this file is a local
 * copy, rebuilt from the manifest when missing. Because the folder is in the repo (not in
 * `~/.agent-os`), `agent-os projects forget` and then `agent-os init` keep the same ID.
 */
export const ProjectRecord = Schema.Struct({
  v: Schema.Literal(1),
  id: ProjectId,
  /** The project name: the folder name, or `--name`. Also the default forge repo name. */
  name: Schema.NonEmptyString,
  createdAt: Schema.DateTimeUtcFromString,
  forge: ProjectForgeLink,
})
export type ProjectRecord = typeof ProjectRecord.Type

/** One entry of `list`: the link in `~/.agent-os/projects/` and what it points to. */
export type ListedProject =
  | { readonly _tag: "Ok"; readonly repo: string; readonly record: ProjectRecord }
  /** The link is broken: the repo was moved or deleted. */
  | { readonly _tag: "Missing"; readonly id: ProjectId; readonly target: string }

/**
 * Reads and writes project records. Infra. Live Layer (after approval): `ProjectStoreLive`,
 * Effect `FileSystem`. Writes go through `~/.agent-os/projects/<id>/project.json` after
 * `DeviceGuard.allowWrite`, so the guard sees a path in the home folder. Each write is atomic
 * (temp file, then rename), so a crash never leaves half a file.
 */
export class ProjectStore extends Context.Service<
  ProjectStore,
  {
    /** Reads `<repo>/.agent-os/project.json`. `None` when the repo was never initialized. */
    readonly readFromRepo: (
      repo: string,
    ) => Effect.Effect<Option.Option<ProjectRecord>, ProjectStoreError>
    /** Writes the record. The project must be linked first (`DeviceGuard.linkProject`). */
    readonly save: (record: ProjectRecord) => Effect.Effect<void, ProjectStoreError>
    /** One readdir of `~/.agent-os/projects/`, then one read per link. Never scans for repos. */
    readonly list: Effect.Effect<ReadonlyArray<ListedProject>, ProjectStoreError>
  }
>()("@agent-os/daemon/project/ProjectStore") {}
