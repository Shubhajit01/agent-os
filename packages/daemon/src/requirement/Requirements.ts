import type {
  AgentEffortLimit,
  AgentModelChoice,
  ModelSettingsOfRequirement,
  ProjectId,
  ProjectNotFound,
  Requirement,
  RequirementDetail,
  RequirementId,
  RequirementName,
  RequirementNotFound,
  RequirementText,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ChangeError, StateError } from "../state/index.ts"

/**
 * Requirements of a project. Journey step 6 (`agent-os req add`, `req list`, `req show`).
 * Use case over `Projects`, `IdGenerator` and `ProjectStateStore`.
 * Flows: docs/requirements.md. A change is a new requirement that replaces an old one
 * (`ChangeManager`, slice 8).
 */
export class Requirements extends Context.Service<
  Requirements,
  {
    /**
     * Projects.get (unknown project: `ProjectNotFound`, nothing written),
     * IdGenerator.make requirement, ProjectStateStore.apply requirement.created.
     * Returns the new row: version 1, status `draft`, with the fields of `ownModelSettings` that are given.
     */
    readonly add: (
      project: ProjectId,
      text: RequirementText,
      ownModelSettings?: ModelSettingsOfRequirement,
    ) => Effect.Effect<Requirement, ProjectNotFound | ChangeError>
    /**
     * ProjectStateStore.requirement (else `RequirementNotFound`), then apply requirement.renamed.
     * Works at any status: the name is only what people see. Returns the row with the new name.
     */
    readonly changeName: (
      project: ProjectId,
      id: RequirementId,
      name: RequirementName,
    ) => Effect.Effect<Requirement, RequirementNotFound | ChangeError>
    /**
     * ProjectStateStore.requirement (else `RequirementNotFound`), then apply
     * requirement.effortLimit.changed. Works at any status. `undefined`: the agent's limit again.
     * Returns the row with the new limit.
     */
    readonly changeEffortLimit: (
      project: ProjectId,
      id: RequirementId,
      effortLimit: AgentEffortLimit | undefined,
    ) => Effect.Effect<Requirement, RequirementNotFound | ChangeError>
    /**
     * ProjectStateStore.requirement (else `RequirementNotFound`), then apply
     * requirement.modelChoice.changed. Works at any status. `undefined`: the agent's model setting
     * again. Returns the row with the new choice.
     */
    readonly changeModelChoice: (
      project: ProjectId,
      id: RequirementId,
      modelChoice: AgentModelChoice | undefined,
    ) => Effect.Effect<Requirement, RequirementNotFound | ChangeError>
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
