import type { ProjectId, ProjectNotFound } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"
import type { EventStoreError } from "../ledger/Errors.ts"

export class NotAGitRepo extends Schema.TaggedError<NotAGitRepo>()("NotAGitRepo", {
  path: Schema.String,
}) {}

export class ProjectAlreadyInitialized extends Schema.TaggedError<ProjectAlreadyInitialized>()(
  "ProjectAlreadyInitialized",
  { path: Schema.String, project: Schema.String },
) {}

export interface Project {
  readonly id: ProjectId
  /** The repo root: the parent of the `.agent-os/` that the link points to. */
  readonly path: string
  readonly forgeRepo: string | undefined
  /** `missing` when the link is broken: the repo was moved or deleted. */
  readonly status: "ok" | "missing"
}

/**
 * Projects known to this daemon. Journey step 4 (`agent-os init`):
 * check the repo, make the project ID and manifest, `DeviceGuard.linkProject`,
 * link the forge repo, build the cache.
 * `list` is one readdir of `~/.agent-os/projects/`; it never scans the disk for repos.
 */
export class Projects extends Context.Service<
  Projects,
  {
    readonly init: (
      path: string,
    ) => Effect.Effect<Project, NotAGitRepo | ProjectAlreadyInitialized | EventStoreError>
    readonly get: (id: ProjectId) => Effect.Effect<Project, ProjectNotFound>
    readonly list: Effect.Effect<ReadonlyArray<Project>>
    /** Drops a project from this device (removes its link). The repo is not touched. */
    readonly forget: (id: ProjectId) => Effect.Effect<void, ProjectNotFound>
  }
>()("@agent-os/daemon/project/Projects") {}
