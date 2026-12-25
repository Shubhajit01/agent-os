import type { Task, TaskId } from "@agent-os/domain"
import type { ELK, ElkEdgeSection, ElkExtendedEdge, ElkNode } from "elkjs/lib/elk.bundled.js"

/** The size of one task card on the graph, in CSS pixels. */
export const TASK_CARD_WIDTH = 304
export const TASK_CARD_HEIGHT = 72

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
  /** An SVG path along the line's bends, from the needed card to the waiting card. */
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

/** ELK is large (about 1.5 MB), so it loads with the first graph, not with the app. */
const loadElk = (() => {
  let loading: Promise<ELK> | undefined
  return () => {
    loading ??= import("elkjs/lib/elk.bundled.js").then(({ default: ELK }) => new ELK())
    return loading
  }
})()

/**
 * ELK's layered layout, top to bottom, with right-angled lines (decision D5 of the GUI plan).
 * `LONGEST_PATH_SOURCE` puts every task that needs nothing in the top row.
 */
const LAYERED_TOP_TO_BOTTOM = {
  "elk.algorithm": "layered",
  "elk.direction": "DOWN",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.padding": "[top=0,left=0,bottom=0,right=0]",
  "elk.spacing.nodeNode": "56",
  "elk.layered.spacing.nodeNodeBetweenLayers": "80",
  "elk.layered.layering.strategy": "LONGEST_PATH_SOURCE",
}

const dependencyEdgeId = (needed: TaskId, waiting: TaskId) => `${needed}>${waiting}`

const pathAlong = (section: ElkEdgeSection): string =>
  [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ")

const arrowHeadAt = ({ x, y }: { readonly x: number; readonly y: number }): string =>
  `M ${x - 4} ${y - 6} L ${x} ${y} L ${x + 4} ${y - 6}`

const dependencyLineOf = (edge: ElkExtendedEdge): DependencyLine | undefined => {
  const [section] = edge.sections ?? []
  const [needed, waiting] = [edge.sources[0], edge.targets[0]]
  if (section === undefined || needed === undefined || waiting === undefined) return undefined
  return {
    neededTask: needed as TaskId,
    waitingTask: waiting as TaskId,
    path: pathAlong(section),
    arrowHead: arrowHeadAt(section.endPoint),
  }
}

/**
 * Where each task card of one requirement goes, laid out by ELK: the tasks that need nothing at
 * the top, each task below the tasks it needs. A dependency outside the graph (another
 * requirement) draws no line.
 */
export const layOutTaskGraph = async <Item extends CarriesTask>(
  items: ReadonlyArray<Item>,
): Promise<TaskGraphLayout<Item>> => {
  const taskIds = new Set(items.map((item) => item.task.id))
  const edges = items.flatMap(({ task }) =>
    task.dependsOn
      .filter((needed) => taskIds.has(needed))
      .map((needed) => ({
        id: dependencyEdgeId(needed, task.id),
        sources: [needed],
        targets: [task.id],
      })),
  )
  const graph: ElkNode = {
    id: "requirement",
    layoutOptions: LAYERED_TOP_TO_BOTTOM,
    children: items.map(({ task }) => ({
      id: task.id,
      width: TASK_CARD_WIDTH,
      height: TASK_CARD_HEIGHT,
    })),
    edges,
  }
  const laidOut = await (await loadElk()).layout(graph)
  const placeOf = new Map((laidOut.children ?? []).map((node) => [node.id, node]))
  return {
    placedTasks: items.map((item) => ({
      item,
      x: placeOf.get(item.task.id)?.x ?? 0,
      y: placeOf.get(item.task.id)?.y ?? 0,
    })),
    dependencyLines: (laidOut.edges ?? []).flatMap((edge) => dependencyLineOf(edge) ?? []),
    width: laidOut.width ?? 0,
    height: laidOut.height ?? 0,
  }
}
