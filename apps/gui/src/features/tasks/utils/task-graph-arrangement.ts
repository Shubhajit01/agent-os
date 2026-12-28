import type { TaskId } from "@agent-os/domain"
import type { Point, Rectangle } from "./graph-viewport.ts"
import {
  arrowHeadAt,
  type CarriesTask,
  type Dependency,
  roundedPathThrough,
  TASK_CARD_HEIGHT,
  TASK_CARD_WIDTH,
  type TaskGraphLayout,
} from "./task-graph-layout.ts"

/** The cards that the user moved, each at the place where they put it. */
export type MovedCards = ReadonlyMap<TaskId, Point>

/** How far a line runs straight out of a card before it turns. */
const LINE_RUN_OUT = 24

const lineBetween = (needed: Point, waiting: Point): ReadonlyArray<Point> => {
  const start = { x: needed.x + TASK_CARD_WIDTH / 2, y: needed.y + TASK_CARD_HEIGHT }
  const end = { x: waiting.x + TASK_CARD_WIDTH / 2, y: waiting.y }
  if (end.y - start.y >= 2 * LINE_RUN_OUT) {
    if (start.x === end.x) return [start, end]
    const middle = (start.y + end.y) / 2
    return [start, { x: start.x, y: middle }, { x: end.x, y: middle }, end]
  }
  const gap = Math.abs(waiting.x - needed.x) - TASK_CARD_WIDTH
  const beside =
    gap > 0 ? (start.x + end.x) / 2 : Math.max(needed.x, waiting.x) + TASK_CARD_WIDTH + LINE_RUN_OUT
  const below = start.y + LINE_RUN_OUT
  const above = end.y - LINE_RUN_OUT
  return [
    start,
    { x: start.x, y: below },
    { x: beside, y: below },
    { x: beside, y: above },
    { x: end.x, y: above },
    end,
  ]
}

/**
 * The layout with the user's moves: a moved card sits where the user put it, and each line to or
 * from it is drawn again. The other lines keep their route.
 */
export const arrangedTaskGraph = <Item extends CarriesTask>(
  layout: TaskGraphLayout<Item>,
  movedCards: MovedCards,
): TaskGraphLayout<Item> => {
  if (movedCards.size === 0) return layout
  const placedTasks = layout.placedTasks.map((placed) => ({
    ...placed,
    ...movedCards.get(placed.item.task.id),
  }))
  const placeOf = new Map(placedTasks.map((placed) => [placed.item.task.id, placed]))
  const redrawn = (dependency: Dependency) => {
    const needed = placeOf.get(dependency.neededTask)
    const waiting = placeOf.get(dependency.waitingTask)
    if (needed === undefined || waiting === undefined) return []
    const points = lineBetween(needed, waiting)
    return [
      {
        ...dependency,
        path: roundedPathThrough(points),
        arrowHead: arrowHeadAt(points.at(-1) ?? waiting),
      },
    ]
  }
  const isMoved = ({ neededTask, waitingTask }: Dependency) =>
    movedCards.has(neededTask) || movedCards.has(waitingTask)
  return {
    ...layout,
    placedTasks,
    dependencyLines: layout.dependencyLines.flatMap((line) =>
      isMoved(line) ? redrawn(line) : [line],
    ),
  }
}

/** The smallest rectangle of the graph that holds every card. */
export const boundsOfCards = (placedCards: ReadonlyArray<Point>): Rectangle => {
  if (placedCards.length === 0) return { x: 0, y: 0, width: 1, height: 1 }
  const x = Math.min(...placedCards.map((card) => card.x))
  const y = Math.min(...placedCards.map((card) => card.y))
  return {
    x,
    y,
    width: Math.max(...placedCards.map((card) => card.x)) - x + TASK_CARD_WIDTH,
    height: Math.max(...placedCards.map((card) => card.y)) - y + TASK_CARD_HEIGHT,
  }
}
