import type { TaskId, TaskInList } from "@agent-os/domain"
import type {
  ELK,
  ElkEdgeSection,
  ElkExtendedEdge,
  ElkNode,
  ElkPoint,
  ElkPort,
} from "elkjs/lib/elk.bundled.js"

/** The size of one task card on the graph, in CSS pixels. */
export const TASK_CARD_WIDTH = 304
export const TASK_CARD_HEIGHT = 72

/** Anything that carries a task: the graph keeps it with the card's place. */
export interface CarriesTask {
  readonly task: TaskInList
}

export interface PlacedTask<Item extends CarriesTask> {
  readonly item: Item
  /** The top left corner of the card. */
  readonly x: number
  readonly y: number
}

export interface Dependency {
  readonly neededTask: TaskId
  readonly waitingTask: TaskId
}

/** A line from the task that is needed to the task that needs it. */
export interface DependencyLine extends Dependency {
  /** An SVG path along the line's rounded bends, from the needed card to the waiting card. */
  readonly path: string
  /** An SVG path: the arrow head at the waiting card. */
  readonly arrowHead: string
}

export interface TaskGraphLayout<Item extends CarriesTask> {
  readonly placedTasks: ReadonlyArray<PlacedTask<Item>>
  readonly dependencyLines: ReadonlyArray<DependencyLine>
  readonly width: number
  readonly height: number
}

/** ELK is large (about 1.5 MB), so it is not part of the app's first script. */
const loadElk = (() => {
  let loading: Promise<ELK> | undefined
  return () => {
    loading ??= import("elkjs/lib/elk.bundled.js").then(
      ({ default: ELK }) => new ELK(),
      (failure) => {
        loading = undefined
        throw failure
      },
    )
    return loading
  }
})()

/** Loads the graph's layout code before the user opens a graph. */
export const loadGraphLayoutCode = async (): Promise<void> => {
  await loadElk()
}

/**
 * ELK's layered layout, top to bottom, with right-angled lines (decision D5 of the GUI plan).
 * `LONGEST_PATH_SOURCE` puts every task that needs nothing in the top row. `BALANCED` puts a card in the
 * middle of the cards it is joined to. The three options on the order keep each row in the order of
 * the items; `greedySwitch` is off because it turns that order around.
 */
const LAYERED_TOP_TO_BOTTOM = {
  "elk.algorithm": "layered",
  "elk.direction": "DOWN",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.padding": "[top=0,left=0,bottom=0,right=0]",
  "elk.spacing.nodeNode": "48",
  "elk.spacing.edgeNode": "24",
  "elk.layered.spacing.nodeNodeBetweenLayers": "72",
  "elk.layered.spacing.edgeNodeBetweenLayers": "24",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "16",
  "elk.separateConnectedComponents": "false",
  "elk.layered.layering.strategy": "LONGEST_PATH_SOURCE",
  "elk.layered.nodePlacement.bk.fixedAlignment": "BALANCED",
  "elk.layered.considerModelOrder.strategy": "PREFER_NODES",
  "elk.layered.crossingMinimization.forceNodeModelOrder": "true",
  "elk.layered.crossingMinimization.greedySwitch.type": "OFF",
}

const dependencyEdgeId = (needed: TaskId, waiting: TaskId) => `${needed}>${waiting}`
const bottomPortId = (task: TaskId) => `${task}:bottom`
const topPortId = (task: TaskId, needed: TaskId) => `${task}:top:${needed}`

const portInTheMiddle = (id: string, side: "NORTH" | "SOUTH"): ElkPort => ({
  id,
  x: TASK_CARD_WIDTH / 2,
  y: side === "NORTH" ? 0 : TASK_CARD_HEIGHT,
  width: 0,
  height: 0,
  layoutOptions: { "elk.port.side": side },
})

/**
 * A card whose lines all leave from the middle of its bottom and arrive at the middle of its top, so
 * cards under each other line up. Each arriving line has its own port in that same place: with one
 * shared port, ELK draws the lines of two needed tasks as one, and nobody can tell them apart.
 */
const cardNode = (task: TaskId, neededTasks: ReadonlyArray<TaskId>): ElkNode => ({
  id: task,
  width: TASK_CARD_WIDTH,
  height: TASK_CARD_HEIGHT,
  layoutOptions: { "elk.portConstraints": "FIXED_POS" },
  ports: [
    portInTheMiddle(bottomPortId(task), "SOUTH"),
    ...neededTasks.map((needed) => portInTheMiddle(topPortId(task, needed), "NORTH")),
  ],
})

const LARGEST_CORNER_RADIUS = 8

const pointToward = (from: ElkPoint, to: ElkPoint, distance: number): ElkPoint => {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  if (length === 0) return from
  return {
    x: from.x + ((to.x - from.x) * distance) / length,
    y: from.y + ((to.y - from.y) * distance) / length,
  }
}

/** The turn at `corner`: a line up to it, then a curve. A short side makes the curve smaller. */
const roundedCorner = (before: ElkPoint, corner: ElkPoint, after: ElkPoint): string => {
  const radius = Math.min(
    LARGEST_CORNER_RADIUS,
    Math.hypot(corner.x - before.x, corner.y - before.y) / 2,
    Math.hypot(after.x - corner.x, after.y - corner.y) / 2,
  )
  const start = pointToward(corner, before, radius)
  const end = pointToward(corner, after, radius)
  return `L ${start.x} ${start.y} Q ${corner.x} ${corner.y} ${end.x} ${end.y}`
}

/** An SVG path through the points, with a rounded turn at each point between the ends. */
export const roundedPathThrough = (points: ReadonlyArray<ElkPoint>): string => {
  const [first] = points
  const last = points.at(-1)
  if (first === undefined || last === undefined) return ""
  const corners = points
    .slice(1, -1)
    .map((corner, index) =>
      roundedCorner(points[index] ?? first, corner, points[index + 2] ?? last),
    )
  return [`M ${first.x} ${first.y}`, ...corners, `L ${last.x} ${last.y}`].join(" ")
}

const pathAlong = ({ startPoint, bendPoints = [], endPoint }: ElkEdgeSection): string =>
  roundedPathThrough([startPoint, ...bendPoints, endPoint])

export const arrowHeadAt = ({ x, y }: { readonly x: number; readonly y: number }): string =>
  `M ${x - 4} ${y - 6} L ${x} ${y} L ${x + 4} ${y - 6}`

const dependencyLineOf = (
  dependency: Dependency,
  edge: ElkExtendedEdge | undefined,
): DependencyLine | undefined => {
  const [section] = edge?.sections ?? []
  if (section === undefined) return undefined
  return {
    ...dependency,
    path: pathAlong(section),
    arrowHead: arrowHeadAt(section.endPoint),
  }
}

/**
 * Where each task card of one requirement goes, laid out by ELK: the tasks that need nothing at
 * the top, each task below the tasks it needs, and in each row from left to right in the order of
 * `items` (give them in the order of `tasksBreadthFirst`). A dependency outside the graph (another
 * requirement) draws no line.
 */
export const layOutTaskGraph = async <Item extends CarriesTask>(
  items: ReadonlyArray<Item>,
): Promise<TaskGraphLayout<Item>> => {
  const taskIds = new Set(items.map((item) => item.task.id))
  const neededTasksOnGraph = (task: TaskInList) =>
    task.dependsOn.filter((needed) => taskIds.has(needed))
  const dependencies = items.flatMap(({ task }) =>
    neededTasksOnGraph(task).map((neededTask) => ({ neededTask, waitingTask: task.id })),
  )
  const graph: ElkNode = {
    id: "requirement",
    layoutOptions: LAYERED_TOP_TO_BOTTOM,
    children: items.map(({ task }) => cardNode(task.id, neededTasksOnGraph(task))),
    edges: dependencies.map(({ neededTask, waitingTask }) => ({
      id: dependencyEdgeId(neededTask, waitingTask),
      sources: [bottomPortId(neededTask)],
      targets: [topPortId(waitingTask, neededTask)],
    })),
  }
  const laidOut = await (await loadElk()).layout(graph)
  const placeOf = new Map((laidOut.children ?? []).map((node) => [node.id, node]))
  const edgeOf = new Map((laidOut.edges ?? []).map((edge) => [edge.id, edge]))
  return {
    placedTasks: items.map((item) => ({
      item,
      x: placeOf.get(item.task.id)?.x ?? 0,
      y: placeOf.get(item.task.id)?.y ?? 0,
    })),
    dependencyLines: dependencies.flatMap(
      (dependency) =>
        dependencyLineOf(
          dependency,
          edgeOf.get(dependencyEdgeId(dependency.neededTask, dependency.waitingTask)),
        ) ?? [],
    ),
    width: laidOut.width ?? 0,
    height: laidOut.height ?? 0,
  }
}
