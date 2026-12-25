import type { Task } from "@agent-os/domain"
import { groupOfTask, type TaskGroupName, type TaskRow } from "./task-groups.ts"

const STATUS_WORDS: Record<TaskGroupName, string> = {
  WaitingForYou: "Waits for you",
  Running: "Running",
  InReview: "In review",
  Planned: "Planned",
  Merged: "Merged",
}

/** The status word on a task card and in the detail: "Running", "Waits for you", … */
export const taskStatusWords = (row: TaskRow): string => {
  const group = groupOfTask(row)
  return group === undefined ? "Discarded" : STATUS_WORDS[group]
}

/** Where the task works: the first path it writes, or nothing. */
export const taskWorkPlace = (task: Task): string | undefined => task.spec.writes[0]

/** "Task 2 of 5": the place of the task in the requirement's list. */
export const taskPositionText = (task: Task, requirementTasks: ReadonlyArray<Task>): string => {
  const position = requirementTasks.findIndex((candidate) => candidate.id === task.id) + 1
  return `Task ${position} of ${requirementTasks.length}`
}

/** Why the task waits, runs or ended, in one sentence for the detail panel. */
export const whyTaskIsWhereItIs = (row: TaskRow): string => {
  const { task } = row
  if (row.blockingQuestion !== undefined) {
    return `A question blocks it: ${row.blockingQuestion.question}`
  }
  const [firstNeeded, ...otherNeeded] = row.unfinishedDependencyTitles
  switch (task.status) {
    case "planned":
      if (firstNeeded === undefined)
        return "It needs nothing more. It starts when an agent is free."
      return otherNeeded.length === 0
        ? `It waits for ${firstNeeded} to merge.`
        : `It waits for ${firstNeeded} and ${otherNeeded.length} more to merge.`
    case "claimed":
    case "running":
      return task.dependsOn.length === 0
        ? "It needs no other task."
        : "Every task it needs is merged."
    case "verified":
      return "The agent finished. The PR opens in the next round."
    case "in_review":
      return "Its PR waits for the checks and the merge."
    case "done":
      return "Its PR is merged."
    case "failed":
      return task.note ?? "The task failed."
    case "discarded":
      return task.note ?? "The requirement changed, so this task is not needed."
  }
}

/** "4 of 6 merged" for the graph's header. */
export const mergedCountText = (requirementTasks: ReadonlyArray<Task>): string => {
  const merged = requirementTasks.filter((task) => task.status === "done").length
  return `${merged} of ${requirementTasks.length} merged`
}
