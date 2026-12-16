import type {
  ProjectId,
  ProjectNotFound,
  Requirement,
  RequirementDetail,
  RequirementId,
  RequirementNotFound,
  RequirementText,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ProjectRegistryError } from "../project/index.ts"
import type { ChangeError, StateError } from "../state/index.ts"

/**
 * Requirements of a project. Journey step 6 (`agent-os req add`, `req list`, `req show`).
 * Use case over `Projects`, `IdGenerator` and `ProjectStateStore`.
 * Flows: docs/slice5-requirements.md. Changing a requirement (`req edit`) is slice 8
 * (`ChangeManager`); compiling one is a later part of slice 5.
 */
export class Requirements extends Context.Service<
  Requirements,
  {
    /**
     * Projects.get (unknown project: `ProjectNotFound`, nothing written),
     * IdGenerator.make requirement, ProjectStateStore.apply requirement.created.
     * Returns the new row: version 1, status `draft`.
     */
    readonly add: (
      project: ProjectId,
      text: RequirementText,
    ) => Effect.Effect<Requirement, ProjectNotFound | ProjectRegistryError | ChangeError>
    /** ProjectStateStore.requirements: every requirement of the project, oldest first. */
    readonly list: (project: ProjectId) => Effect.Effect<ReadonlyArray<Requirement>, StateError>
    /**
     * ProjectStateStore.requirement, openDiscussions and tasks, each kept to this requirement
     * (tasks: current version, not discarded).
     */
    readonly get: (
      project: ProjectId,
      id: RequirementId,
    ) => Effect.Effect<RequirementDetail, RequirementNotFound | StateError>
  }
>()("@agent-os/daemon/requirement/Requirements") {}
