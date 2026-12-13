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
  readonly path: string
  readonly forgeRepo: string | undefined
}

/**
 * Projects known to this daemon. Journey step 4 (`agent-os init`):
 * check the repo, make the project ID and manifest, link the forge repo, build the cache.
 */
export class Projects extends Context.Service<
  Projects,
  {
    readonly init: (
      path: string,
    ) => Effect.Effect<Project, NotAGitRepo | ProjectAlreadyInitialized | EventStoreError>
    readonly get: (id: ProjectId) => Effect.Effect<Project, ProjectNotFound>
    readonly list: Effect.Effect<ReadonlyArray<Project>>
  }
>()("@agent-os/daemon/project/Projects") {}
