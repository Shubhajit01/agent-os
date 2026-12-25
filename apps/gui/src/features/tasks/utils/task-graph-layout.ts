import type { Task, TaskId } from "@agent-os/domain"

/** The size of one task card on the graph, and the space between cards, in CSS pixels. */
export const TASK_CARD_WIDTH = 304
export const TASK_CARD_HEIGHT = 72
const SPACE_BETWEEN_CARDS = 56
const SPACE_BETWEEN_ROWS = 80

/** Anything that carries a task: the graph keeps it with the card's place. */
export interface CarriesTask {
  readonly task: Task
}

export interface PlacedTask<Item extends CarriesTask> {
  readonly item: Item
  /** The top left corner of the card. */
  readonly x: number
  readonly y: number
}

/** A line from the task that is needed to the task that needs it. */
export interface DependencyLine {
  readonly neededTask: TaskId
  readonly waitingTask: TaskId
  /** An SVG path: down from the needed card, across, then down to the waiting card. */
  readonly path: string
  /** An SVG path: the arrow head at the top of the waiting card. */
  readonly arrowHead: string
}

export interface TaskGraphLayout<Item extends CarriesTask> {
  readonly placedTasks: ReadonlyArray<PlacedTask<Item>>
  readonly dependencyLines: ReadonlyArray<DependencyLine>
  readonly width: number
  readonly height: number
}

/**
 * The row of each task: 0 for a task that needs no task of the graph, else one row below the
 * lowest task it needs. A dependency outside the graph (another requirement) does not count.
 */
const rowOfEachTask = (tasks: ReadonlyArray<Task>): ReadonlyMap<TaskId, number> => {
  const tasksById = new Map(tasks.map((task) => [task.id, task]))
  const rows = new Map<TaskId, number>()
  const rowOf = (task: Task, path: ReadonlySet<TaskId>): number => {
    const known = rows.get(task.id)
    if (known !== undefined) return known
    const neededRows = task.dependsOn.flatMap((dependencyId) => {
      const dependency = tasksById.get(dependencyId)
      if (dependency === undefined || path.has(dependencyId)) return []
      return [rowOf(dependency, new Set([...path, task.id]))]
    })
    const row = neededRows.length === 0 ? 0 : Math.max(...neededRows) + 1
    rows.set(task.id, row)
    return row
  }
  for (const task of tasks) rowOf(task, new Set())
  return rows
}

const dependencyLineBetween = (
  needed: PlacedTask<CarriesTask>,
  waiting: PlacedTask<CarriesTask>,
): DependencyLine => {
  const startX = needed.x + TASK_CARD_WIDTH / 2
  const startY = needed.y + TASK_CARD_HEIGHT
  const endX = waiting.x + TASK_CARD_WIDTH / 2
  const endY = waiting.y
  const turnY = endY - SPACE_BETWEEN_ROWS / 2
  return {
    neededTask: needed.item.task.id,
    waitingTask: waiting.item.task.id,
    path: `M ${startX} ${startY} V ${turnY} H ${endX} V ${endY}`,
    arrowHead: `M ${endX - 4} ${endY - 6} L ${endX} ${endY} L ${endX + 4} ${endY - 6}`,
  }
}

/**
 * Where each task card of one requirement goes: rows from the tasks that need nothing at the top
 * to the tasks that wait the longest at the bottom, each row in the middle of the widest one.
 */
export const layOutTaskGraph = <Item extends CarriesTask>(
  items: ReadonlyArray<Item>,
): TaskGraphLayout<Item> => {
  const rows = rowOfEachTask(items.map((item) => item.task))
  const rowCount = items.length === 0 ? 0 : Math.max(...rows.values()) + 1
  const itemsInRow = Array.from({ length: rowCount }, (_, row) =>
    items.filter((item) => rows.get(item.task.id) === row),
  )
  const rowWidth = (count: number) =>
    count * TASK_CARD_WIDTH + Math.max(0, count - 1) * SPACE_BETWEEN_CARDS
  const width = Math.max(0, ...itemsInRow.map((row) => rowWidth(row.length)))
  const placedTasks = itemsInRow.flatMap((rowItems, row) => {
    const left = (width - rowWidth(rowItems.length)) / 2
    return rowItems.map(
      (item, column): PlacedTask<Item> => ({
        item,
        x: left + column * (TASK_CARD_WIDTH + SPACE_BETWEEN_CARDS),
        y: row * (TASK_CARD_HEIGHT + SPACE_BETWEEN_ROWS),
      }),
    )
  })
  const placedById = new Map(placedTasks.map((placed) => [placed.item.task.id, placed]))
  const dependencyLines = placedTasks.flatMap((waiting) =>
    waiting.item.task.dependsOn.flatMap((dependencyId) => {
      const needed = placedById.get(dependencyId)
      return needed === undefined ? [] : [dependencyLineBetween(needed, waiting)]
    }),
  )
  const height = rowCount * TASK_CARD_HEIGHT + Math.max(0, rowCount - 1) * SPACE_BETWEEN_ROWS
  return { placedTasks, dependencyLines, width, height }
}
