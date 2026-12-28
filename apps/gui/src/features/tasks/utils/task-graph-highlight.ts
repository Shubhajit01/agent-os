import type { TaskId } from "@agent-os/domain"
import type { Dependency, DependencyLine } from "./task-graph-layout.ts"
import type { TaskGroupName } from "./task-groups.ts"

/** The pointed task, the tasks it needs and the tasks that need it. */
export const taskAndItsNeighbors = (
  task: TaskId,
  dependencies: ReadonlyArray<Dependency>,
): ReadonlySet<TaskId> =>
  new Set([
    task,
    ...dependencies.flatMap(({ neededTask, waitingTask }) => {
      if (neededTask === task) return [waitingTask]
      return waitingTask === task ? [neededTask] : []
    }),
  ])

export const lineTouches = (line: DependencyLine, task: TaskId): boolean =>
  line.neededTask === task || line.waitingTask === task

/** How far the needed task of a line is: the line's color says it. */
export type LineProgress = "NeededWorkIsDone" | "NeededWorkIsUnderWay" | "NeededWorkIsNotStarted"

export const progressOfNeededWork = (neededGroup: TaskGroupName | undefined): LineProgress => {
  if (neededGroup === "Done") return "NeededWorkIsDone"
  return neededGroup === "Running" || neededGroup === "InReview"
    ? "NeededWorkIsUnderWay"
    : "NeededWorkIsNotStarted"
}
