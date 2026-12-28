import { type TaskInList, taskNumberText } from "@agent-os/domain"

const countOfTasks = (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`

/** The heading over a planned requirement's tasks: "4 tasks planned", "1 of 4 tasks done". */
export const plannedTasksHeading = (tasks: ReadonlyArray<TaskInList>): string => {
  const doneCount = tasks.filter((task) => task.status === "done").length
  if (doneCount === 0) return `${countOfTasks(tasks.length)} planned`
  return `${doneCount} of ${countOfTasks(tasks.length)} done`
}

const workNow = (tasksAtWork: ReadonlyArray<TaskInList>): string | undefined => {
  const [first] = tasksAtWork
  if (first === undefined) return undefined
  return tasksAtWork.length === 1
    ? `An agent works on ${taskNumberText(first)}.`
    : `Agents work on ${tasksAtWork.length} tasks.`
}

/** What happens with the tasks now, or what they wait for. */
export const whatHappensWithTasksNow = (
  tasks: ReadonlyArray<TaskInList>,
  projectIsPaused: boolean,
): string => {
  const failed = tasks.find((task) => task.status === "failed")
  if (failed !== undefined) return `${taskNumberText(failed)} failed. Open it to try again.`
  if (tasks.every((task) => task.status === "done")) return "Nothing more to do."
  const atWork = workNow(
    tasks.filter((task) => task.status === "claimed" || task.status === "running"),
  )
  if (projectIsPaused) return ["Work is paused.", atWork].filter(Boolean).join(" ")
  if (atWork !== undefined) return atWork
  const waitingToMerge = tasks.filter(
    (task) => task.status === "verified" || task.status === "in_review",
  ).length
  if (waitingToMerge > 0) {
    return `${countOfTasks(waitingToMerge)} ${waitingToMerge === 1 ? "waits" : "wait"} to merge.`
  }
  return "The tasks start on their own."
}
