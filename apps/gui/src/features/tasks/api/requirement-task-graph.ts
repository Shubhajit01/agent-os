import type { ProjectId, Requirement, RequirementId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"
import { currentTasksOfRequirement } from "@/lib/requirement-tasks.ts"
import type { ProjectScheduler, TaskRow } from "../utils/task-groups.ts"
import { tasksBreadthFirst } from "../utils/task-order.ts"
import { loadTasksOfProject } from "./task-overview.ts"

/** The task graph of one requirement: its current tasks, its project and the scheduler. */
export interface RequirementTaskGraph {
  readonly project: typeof ProjectSummary.Type
  readonly requirement: Requirement
  /** The current version's tasks, without discarded ones, breadth first. */
  readonly rows: ReadonlyArray<TaskRow>
  /** The tasks of every requirement: an error or an agent at work can be on any of them. */
  readonly projectRows: ReadonlyArray<TaskRow>
  readonly scheduler: ProjectScheduler
}

/** The address names a project or a requirement that is not there (any more). */
export class TaskGraphNotFound {
  readonly _tag = "TaskGraphNotFound"
}

const loadRequirementTaskGraph = (
  daemon: DaemonClient,
  projectId: ProjectId,
  requirementId: RequirementId,
) =>
  Effect.gen(function* () {
    const projects = yield* daemon["project.list"]()
    const project = projects.find((candidate) => candidate.id === projectId)
    if (project === undefined) return yield* Effect.fail(new TaskGraphNotFound())
    const { rows, requirements, scheduler } = yield* loadTasksOfProject(daemon, project)
    const requirement = requirements.find((candidate) => candidate.id === requirementId)
    if (requirement === undefined) return yield* Effect.fail(new TaskGraphNotFound())
    const currentTaskIds = new Set(
      currentTasksOfRequirement(
        requirement,
        rows.map((row) => row.task),
      ).map((task) => task.id),
    )
    return {
      project,
      requirement,
      rows: tasksBreadthFirst(rows.filter((row) => currentTaskIds.has(row.task.id))),
      projectRows: rows,
      scheduler,
    }
  })

export const requirementTaskGraphQuestion = (
  project: ProjectId,
  requirement: RequirementId,
): DaemonQuestion<RequirementTaskGraph> => ({
  key: `task graph of ${project} ${requirement}`,
  ask: (daemon) => loadRequirementTaskGraph(daemon, project, requirement),
})

/**
 * The graph of one requirement's tasks. It loads again after each `daemon.watch` event.
 * Read it under `Loading`.
 */
export function createRequirementTaskGraph(
  project: ProjectId,
  requirement: RequirementId,
): Accessor<RequirementTaskGraph> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    return requirementTaskGraphQuestion(project, requirement)
  })
}
