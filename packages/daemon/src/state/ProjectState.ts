import type {
  AttemptId,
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

/** The PR of one attempt of a task (`pr.linked`). */
export interface PrLink {
  readonly task: TaskId
  readonly attemptId: AttemptId
  readonly branch: string
  readonly pr: number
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
    /** The PR of the task's latest attempt, if it has one. */
    readonly prLink: (
      project: ProjectId,
      task: TaskId,
    ) => Effect.Effect<PrLink | undefined, ProjectionError>
  }
>()("@agent-os/daemon/state/ProjectState") {}
