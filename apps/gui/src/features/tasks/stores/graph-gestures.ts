import type { TaskId } from "@agent-os/domain"
import type { Point } from "../utils/graph-viewport.ts"

/** What the pointer, the wheel and the keyboard ask of the graph. */
export interface GraphGestures {
  /** `delta` in canvas pixels. */
  readonly pan: (delta: Point) => void
  readonly zoom: (anchor: Point, factor: number) => void
  readonly zoomFromMiddle: (factor: number) => void
  readonly fit: () => void
  /** Starts to move a card. The answer moves it, `delta` in canvas pixels from where it started. */
  readonly pickUpCard: (task: TaskId) => (delta: Point) => void
  readonly putDownCard: () => void
  readonly showCard: (task: TaskId) => void
}

/** A press that moves less than this is a click, not a drag. */
const DRAG_STARTS_AFTER = 4
const KEY_PAN_STEP = 64
const KEY_CARD_STEP = 16
export const KEY_ZOOM_FACTOR = 1.25

const taskOfEvent = (event: Event): TaskId | undefined =>
  (event.target as Element).closest<HTMLElement>("[data-task]")?.dataset.task as TaskId | undefined

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

const pointInElement = (element: Element, event: { clientX: number; clientY: number }): Point => {
  const box = element.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

const middleOf = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

const listenToWheel = (canvas: HTMLElement, gestures: GraphGestures, signal: AbortSignal) => {
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault()
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-Math.max(-50, Math.min(50, event.deltaY * pixels)) / 100)
        gestures.zoom(pointInElement(canvas, event), factor)
      } else {
        gestures.pan({ x: -event.deltaX * pixels, y: -event.deltaY * pixels })
      }
    },
    { passive: false, signal },
  )
}

/** One finger or mouse button moves the graph or one card; two fingers zoom. */
const listenToPointers = (canvas: HTMLElement, gestures: GraphGestures, signal: AbortSignal) => {
  const pointers = new Map<number, Point>()
  let pressedAt: Point = { x: 0, y: 0 }
  let pressedTask: TaskId | undefined
  let dragCard: ((delta: Point) => void) | undefined
  let isDragging = false
  let hasDragged = false
  /** After a pinch, the finger that stays down drags nothing. */
  let hasPinched = false

  const startDrag = (pointer: number) => {
    isDragging = true
    hasDragged = true
    canvas.setPointerCapture(pointer)
    canvas.dataset.dragging = ""
    dragCard = pressedTask === undefined ? undefined : gestures.pickUpCard(pressedTask)
  }
  const endCardDrag = () => {
    if (dragCard !== undefined) gestures.putDownCard()
    dragCard = undefined
  }
  const pinch = (pointer: number, to: Point) => {
    const [first, second] = [...pointers.values()]
    pointers.set(pointer, to)
    const [nextFirst, nextSecond] = [...pointers.values()]
    if (!first || !second || !nextFirst || !nextSecond) return
    const before = middleOf(first, second)
    const after = middleOf(nextFirst, nextSecond)
    gestures.pan({ x: after.x - before.x, y: after.y - before.y })
    const spread = distance(first, second)
    if (spread > 0) gestures.zoom(after, distance(nextFirst, nextSecond) / spread)
  }
  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId) || pointers.size > 0) return
    endCardDrag()
    isDragging = false
    delete canvas.dataset.dragging
  }

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button > 1) return
      if (pointers.size === 0) {
        hasDragged = false
        hasPinched = false
      } else {
        hasPinched = true
        hasDragged = true
        endCardDrag()
      }
      pointers.set(event.pointerId, pointInElement(canvas, event))
      pressedAt = pointInElement(canvas, event)
      pressedTask = taskOfEvent(event)
    },
    { signal },
  )
  canvas.addEventListener(
    "pointermove",
    (event) => {
      const from = pointers.get(event.pointerId)
      if (from === undefined) return
      const to = pointInElement(canvas, event)
      if (pointers.size > 1) {
        pinch(event.pointerId, to)
        return
      }
      if (hasPinched) return
      if (!isDragging) {
        if (distance(pressedAt, to) < DRAG_STARTS_AFTER) return
        startDrag(event.pointerId)
      }
      pointers.set(event.pointerId, to)
      if (dragCard !== undefined) dragCard({ x: to.x - pressedAt.x, y: to.y - pressedAt.y })
      else gestures.pan({ x: to.x - from.x, y: to.y - from.y })
    },
    { signal },
  )
  // On the window: a press can end outside the canvas before it became a drag.
  window.addEventListener("pointerup", release, { signal })
  window.addEventListener("pointercancel", release, { signal })
  canvas.addEventListener("dragstart", (event) => event.preventDefault(), { signal })
  canvas.addEventListener(
    "click",
    (event) => {
      // A click from the keyboard (`detail` 0) never ends a drag.
      if (!hasDragged || event.detail === 0) return
      hasDragged = false
      event.preventDefault()
      event.stopPropagation()
    },
    { capture: true, signal },
  )
}

/** Arrows move the graph, Shift and arrows move the focused card, plus and minus zoom, 0 fits. */
const listenToKeys = (canvas: HTMLElement, gestures: GraphGestures, signal: AbortSignal) => {
  canvas.addEventListener(
    "keydown",
    (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const arrow = ARROWS[event.key]
      const task = taskOfEvent(event)
      if (arrow && event.shiftKey && task !== undefined) {
        gestures.pickUpCard(task)({ x: arrow.x * KEY_CARD_STEP, y: arrow.y * KEY_CARD_STEP })
        gestures.putDownCard()
      } else if (arrow) {
        gestures.pan({ x: -arrow.x * KEY_PAN_STEP, y: -arrow.y * KEY_PAN_STEP })
      } else if (event.key === "+" || event.key === "=") {
        gestures.zoomFromMiddle(KEY_ZOOM_FACTOR)
      } else if (event.key === "-") {
        gestures.zoomFromMiddle(1 / KEY_ZOOM_FACTOR)
      } else if (event.key === "0") {
        gestures.fit()
      } else return
      event.preventDefault()
    },
    { signal },
  )
  canvas.addEventListener(
    "focusin",
    (event) => {
      const task = taskOfEvent(event)
      if (task !== undefined && (event.target as Element).matches(":focus-visible")) {
        gestures.showCard(task)
      }
    },
    { signal },
  )
}

/** Listens on the canvas until the answer is called. */
export const listenToGraphGestures = (
  canvas: HTMLElement,
  gestures: GraphGestures,
): (() => void) => {
  const stop = new AbortController()
  listenToWheel(canvas, gestures, stop.signal)
  listenToPointers(canvas, gestures, stop.signal)
  listenToKeys(canvas, gestures, stop.signal)
  return () => stop.abort()
}
