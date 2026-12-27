import type { TaskId } from "@agent-os/domain"
import type { CarriesTask } from "./task-graph-layout.ts"

/**
 * The tasks of one requirement breadth first: the ones that need nothing, then the tasks that wait
 * only for those, and so on. So the order is row by row on the graph, and each task comes after the
 * tasks it needs. A needed task of another requirement does not count.
 */
export const tasksBreadthFirst = <Item extends CarriesTask>(
  items: ReadonlyArray<Item>,
): ReadonlyArray<Item> => {
  const taskIds = new Set(items.map((item) => item.task.id))
  const neededTasksNotPlaced = new Map(
    items.map(({ task }) => [
      task.id,
      new Set(task.dependsOn.filter((needed) => taskIds.has(needed))),
    ]),
  )
  const takeTasksThatOnlyWaitedFor = (placed: TaskId): ReadonlyArray<Item> =>
    items.filter(({ task }) => {
      const notPlaced = neededTasksNotPlaced.get(task.id)
      return notPlaced?.delete(placed) === true && notPlaced.size === 0
    })
  const ordered = items.filter(({ task }) => neededTasksNotPlaced.get(task.id)?.size === 0)
  for (const { task } of ordered) ordered.push(...takeTasksThatOnlyWaitedFor(task.id))
  return ordered
}

/** The tasks before and after `task` in `items`; none at the two ends. */
export const neighborsOfTask = (
  task: TaskId,
  items: ReadonlyArray<CarriesTask>,
): { readonly previous: TaskId | undefined; readonly next: TaskId | undefined } => {
  const index = items.findIndex((item) => item.task.id === task)
  return { previous: items[index - 1]?.task.id, next: items[index + 1]?.task.id }
}
