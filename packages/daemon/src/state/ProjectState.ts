import type {
  Discussion,
  ProjectId,
  Requirement,
  RequirementId,
  RequirementNotFound,
  Task,
  TaskId,
  TaskNotFound,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ProjectionError } from "./Errors.ts"

export interface ForgeLink {
  readonly task: TaskId
  readonly issue: number
  readonly branch: string
  readonly pr: number | undefined
}

/** Read-only queries on the read model of one project. */
export class ProjectState extends Context.Service<
  ProjectState,
  {
    readonly requirement: (
      project: ProjectId,
      id: RequirementId,
    ) => Effect.Effect<Requirement, RequirementNotFound | ProjectionError>
    readonly requirements: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<Requirement>, ProjectionError>
    readonly task: (
      project: ProjectId,
      id: TaskId,
    ) => Effect.Effect<Task, TaskNotFound | ProjectionError>
    readonly tasks: (project: ProjectId) => Effect.Effect<ReadonlyArray<Task>, ProjectionError>
    /**
     * The one query the scheduler reads: planned tasks whose dependencies are done
     * and that no open discussion blocks (invariant 8).
     */
    readonly readyTasks: (project: ProjectId) => Effect.Effect<ReadonlyArray<Task>, ProjectionError>
    readonly openDiscussions: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<Discussion>, ProjectionError>
    readonly forgeLink: (
      project: ProjectId,
      task: TaskId,
    ) => Effect.Effect<ForgeLink | undefined, ProjectionError>
  }
>()("@agent-os/daemon/state/ProjectState") {}
