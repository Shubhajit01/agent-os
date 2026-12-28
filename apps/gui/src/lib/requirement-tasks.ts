import type { Requirement, TaskInList } from "@agent-os/domain"

/** The current version's tasks of a requirement, without discarded ones, from all its project's tasks. */
export const currentTasksOfRequirement = (
  requirement: Requirement,
  projectTasks: ReadonlyArray<TaskInList>,
): ReadonlyArray<TaskInList> =>
  projectTasks.filter(
    (task) =>
      task.requirementId === requirement.id &&
      task.requirementVersion === requirement.version &&
      task.status !== "discarded",
  )
