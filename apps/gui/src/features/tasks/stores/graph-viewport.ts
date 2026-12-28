import type { TaskId } from "@agent-os/domain"
import { type Accessor, createEffect, createSignal, onSettled } from "solid-js"
import {
  fittedViewport,
  type GraphViewport,
  movedBy,
  openingViewport,
  type Point,
  type Size,
  viewportThatShows,
  zoomedAt,
} from "../utils/graph-viewport.ts"
import { boundsOfCards } from "../utils/task-graph-arrangement.ts"
import {
  type CarriesTask,
  TASK_CARD_HEIGHT,
  TASK_CARD_WIDTH,
  type TaskGraphLayout,
} from "../utils/task-graph-layout.ts"
import { type GraphGestures, listenToGraphGestures } from "./graph-gestures.ts"
import type { TaskArrangement } from "./task-arrangement.ts"

/** Card moves go in steps of this size, so cards that lined up can line up again. */
const CARD_MOVE_STEP = 8

const inSteps = (length: number) => Math.round(length / CARD_MOVE_STEP) * CARD_MOVE_STEP

export interface GraphView extends Pick<GraphGestures, "zoomFromMiddle" | "fit"> {
  /** `undefined` until the canvas and the layout have a size. */
  readonly viewport: Accessor<GraphViewport | undefined>
  readonly showActualSize: () => void
  /** The `ref` of the canvas element. */
  readonly holdCanvas: (canvas: HTMLElement) => void
}

/**
 * Pan, zoom and card moves on the graph. A graph opens fitted, and moves to the chosen task's card
 * when another task is chosen or the canvas changes its size.
 */
export function createGraphView(
  layout: Accessor<TaskGraphLayout<CarriesTask>>,
  chosenTask: Accessor<TaskId | undefined>,
  arrangement: TaskArrangement,
): GraphView {
  let canvas: HTMLElement | undefined
  let latest: GraphViewport | undefined
  let latestLayout: TaskGraphLayout<CarriesTask> | undefined
  const [viewport, setViewport] = createSignal<GraphViewport | undefined>(undefined)
  const [canvasSize, setCanvasSize] = createSignal<Size | undefined>(undefined)

  const show = (next: GraphViewport) => {
    latest = next
    setViewport(next)
  }
  const change = (changed: (current: GraphViewport) => GraphViewport) => {
    if (latest !== undefined) show(changed(latest))
  }
  const sizeOfCanvas = (): Size => ({
    width: canvas?.clientWidth ?? 0,
    height: canvas?.clientHeight ?? 0,
  })
  const placeOfCard = (task: TaskId) =>
    latestLayout?.placedTasks.find((placed) => placed.item.task.id === task)
  const showCard = (task: TaskId) => {
    const place = placeOfCard(task)
    if (place === undefined) return
    const card = { ...place, width: TASK_CARD_WIDTH, height: TASK_CARD_HEIGHT }
    change((current) => viewportThatShows(current, card, sizeOfCanvas()))
  }
  const zoomFromMiddle = (factor: number) => {
    const { width, height } = sizeOfCanvas()
    change((current) => zoomedAt(current, { x: width / 2, y: height / 2 }, factor))
  }
  const fit = () => {
    const cards = latestLayout?.placedTasks ?? []
    change(() => fittedViewport(boundsOfCards(cards), sizeOfCanvas()))
  }
  const pickUpCard = (task: TaskId) => {
    const start = placeOfCard(task)
    return (delta: Point) => {
      if (start === undefined || latest === undefined) return
      arrangement.moveCard(task, {
        x: start.x + inSteps(delta.x / latest.scale),
        y: start.y + inSteps(delta.y / latest.scale),
      })
    }
  }
  const gestures: GraphGestures = {
    pan: (delta) => change((current) => movedBy(current, delta)),
    zoom: (anchor, factor) => change((current) => zoomedAt(current, anchor, factor)),
    zoomFromMiddle,
    fit,
    pickUpCard,
    putDownCard: arrangement.saveArrangement,
    showCard,
  }

  createEffect(layout, (current) => {
    latestLayout = current
  })

  let shownFor = ""
  createEffect(
    () => ({ size: canvasSize(), chosen: chosenTask(), cards: layout().placedTasks }),
    ({ size, chosen, cards }) => {
      if (size === undefined || size.width === 0) return
      if (latest === undefined && cards.length > 0)
        show(openingViewport(boundsOfCards(cards), size))
      const reason = `${size.width}x${size.height} ${chosen}`
      if (reason !== shownFor && chosen !== undefined) showCard(chosen)
      shownFor = reason
    },
  )

  onSettled(() => {
    if (canvas === undefined) return
    const element = canvas
    const measure = new ResizeObserver(() => setCanvasSize(sizeOfCanvas()))
    measure.observe(element)
    const stopListening = listenToGraphGestures(element, gestures)
    return () => {
      measure.disconnect()
      stopListening()
    }
  })

  return {
    viewport,
    zoomFromMiddle,
    fit,
    showActualSize: () => zoomFromMiddle(1 / (latest?.scale ?? 1)),
    holdCanvas: (element) => {
      canvas = element
    },
  }
}
