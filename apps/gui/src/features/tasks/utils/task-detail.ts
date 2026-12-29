import type { TaskInList } from "@agent-os/domain"
import type { StatusPillTone } from "@/ui/status-pill.tsx"
import { lastAttemptProblemInWords, taskFailureInWords } from "./problem-in-words.ts"
import { TASK_GROUP_LOOK } from "./task-group-look.ts"
import { groupOfTask, type TaskRow, taskIsMerged } from "./task-groups.ts"

const lastAttemptDidNotFinish = (row: TaskRow): boolean =>
  row.task.status === "planned" && row.task.note !== undefined && row.blockingQuestion === undefined

/** The status word of a task, the same on every screen: "Running", "Failed", "Merged", … */
export const taskStatusWords = (row: TaskRow): string => {
  if (row.task.status === "failed") return "Failed"
  if (taskIsMerged(row.task)) return "Merged"
  if (lastAttemptDidNotFinish(row)) return row.projectIsPaused ? "Stopped" : "Starts again"
  const group = groupOfTask(row)
  return group === undefined ? "Discarded" : TASK_GROUP_LOOK[group].statusWords
}

/** The color of the status word, the same as its group's on the Tasks tab; red for a failed task. */
export const taskStatusTone = (row: TaskRow): StatusPillTone => {
  if (row.task.status === "failed") return "red"
  if (taskIsMerged(row.task)) return TASK_GROUP_LOOK.Done.pillTone
  const group = groupOfTask(row)
  return group === undefined ? "gray" : TASK_GROUP_LOOK[group].pillTone
}

/** Where the task works: the first path it writes, or nothing. */
export const taskWorkPlace = (task: TaskInList): string | undefined => task.spec.writes[0]

/** "2 of 5": the place of the task in `requirementTasks`. */
export const taskPositionText = (
  task: TaskInList,
  requirementTasks: ReadonlyArray<TaskInList>,
): string => {
  const position = requirementTasks.findIndex((candidate) => candidate.id === task.id) + 1
  return `${position} of ${requirementTasks.length}`
}

const whenPlannedTaskStarts = (row: TaskRow): string => {
  if (row.failedDependencyNumber !== undefined) {
    return `It waits for ${row.failedDependencyNumber}, which failed. Try that task again first.`
  }
  const [firstNeeded, ...otherNeeded] = row.unfinishedDependencyNumbers
  if (firstNeeded !== undefined) {
    return otherNeeded.length === 0
      ? `It waits for ${firstNeeded} to merge.`
      : `It waits for ${firstNeeded} and ${otherNeeded.length} more to merge.`
  }
  if (row.projectIsPaused) return "It starts when you resume the project."
  return row.task.note === undefined
    ? "It needs nothing more. It starts when an agent is free."
    : "It starts again on its own when an agent is free."
}

const whatFollowsTheAgent = (task: TaskInList): string =>
  task.pr === undefined || task.reworkRounds === 0
    ? "When it finishes, the PR opens on its own."
    : "Its PR needs changes. When the agent finishes, the PR is checked again."

/** Why the task waits, runs or ended, in one sentence for the detail panel. */
export const whyTaskIsWhereItIs = (row: TaskRow): string => {
  const { task } = row
  if (row.blockingQuestion !== undefined) {
    return `A question blocks it: ${row.blockingQuestion.question}`
  }
  switch (task.status) {
    case "planned":
      return task.note === undefined
        ? whenPlannedTaskStarts(row)
        : `${lastAttemptProblemInWords(task.note)}. ${whenPlannedTaskStarts(row)}`
    case "claimed":
      return `An agent starts on it now. ${whatFollowsTheAgent(task)}`
    case "running":
      return `An agent works on it now. ${whatFollowsTheAgent(task)}`
    case "verified":
      return "The agent finished. The PR opens in the next round."
    case "in_review":
      return "Its PR waits for the checks and the merge."
    case "done":
      return taskIsMerged(task)
        ? "Its PR is merged."
        : `The agent found nothing to change${task.note === undefined ? "." : `: ${task.note}`}`
    case "failed":
      return taskFailureInWords(task.note)
    case "discarded":
      return task.note ?? "The requirement changed, so this task is not needed."
  }
}

/** What the user can do about a failed task, in the words beside "Try again". */
export const whatToDoAboutFailedTask = (row: TaskRow): string => {
  if (!row.canBeRetried) {
    return `${row.requirementNumber} was replaced or cancelled, so there is nothing to do.`
  }
  const whenItStarts = row.projectIsPaused ? " The work starts when you resume the project." : ""
  return `When you try again, the agent goes on from the work on its branch.${whenItStarts} If it fails again, change ${row.requirementNumber}.`
}

/** "4 of 6 done" for the graph's header. */
export const doneCountText = (requirementTasks: ReadonlyArray<TaskInList>): string => {
  const done = requirementTasks.filter((task) => task.status === "done").length
  return `${done} of ${requirementTasks.length} done`
}
