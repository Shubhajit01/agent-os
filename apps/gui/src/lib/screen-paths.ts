import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"

/** The address of a requirement's panel. */
export const requirementPanelPath = (project: ProjectId, requirement: RequirementId) =>
  `/requirements/${project}/${requirement}`

/** The address of a task on its requirement's graph; with no task, the graph alone. */
export const taskGraphPath = (project: ProjectId, requirement: RequirementId, task?: TaskId) =>
  task === undefined
    ? `/tasks/${project}/${requirement}`
    : `/tasks/${project}/${requirement}/${task}`
