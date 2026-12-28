/** Which part of the graph the canvas shows: the graph is scaled, then moved by `x` and `y`. */
export interface GraphViewport {
  readonly x: number
  readonly y: number
  readonly scale: number
}

export interface Size {
  readonly width: number
  readonly height: number
}

export interface Point {
  readonly x: number
  readonly y: number
}

export interface Rectangle extends Point, Size {}

export const SMALLEST_SCALE = 0.2
export const LARGEST_SCALE = 2
/** A graph opens no smaller than this, so the titles on its cards stay readable. */
const SMALLEST_OPENING_SCALE = 0.6
/** The free space around the graph when it is fitted into the canvas. */
const FIT_MARGIN = 48

const scaleInLimits = (scale: number) => Math.min(LARGEST_SCALE, Math.max(SMALLEST_SCALE, scale))

export const movedBy = (viewport: GraphViewport, delta: Point): GraphViewport => ({
  ...viewport,
  x: viewport.x + delta.x,
  y: viewport.y + delta.y,
})

/** Zooms by `factor` and keeps the part of the graph under `anchor` (a point of the canvas) there. */
export const zoomedAt = (viewport: GraphViewport, anchor: Point, factor: number): GraphViewport => {
  const scale = scaleInLimits(viewport.scale * factor)
  const change = scale / viewport.scale
  return {
    scale,
    x: anchor.x - (anchor.x - viewport.x) * change,
    y: anchor.y - (anchor.y - viewport.y) * change,
  }
}

const centered = (graph: Rectangle, canvas: Size, scale: number): GraphViewport => ({
  scale,
  x: (canvas.width - graph.width * scale) / 2 - graph.x * scale,
  y: (canvas.height - graph.height * scale) / 2 - graph.y * scale,
})

const scaleThatShowsAll = (graph: Rectangle, canvas: Size) =>
  Math.min(
    1,
    (canvas.width - 2 * FIT_MARGIN) / graph.width,
    (canvas.height - 2 * FIT_MARGIN) / graph.height,
  )

/** The whole graph in the middle of the canvas, never larger than its own size. */
export const fittedViewport = (graph: Rectangle, canvas: Size): GraphViewport =>
  centered(graph, canvas, scaleInLimits(scaleThatShowsAll(graph, canvas)))

/**
 * How a graph opens: fitted, but with readable cards. A graph that is then larger than the canvas
 * starts at its top and left edge.
 */
export const openingViewport = (graph: Rectangle, canvas: Size): GraphViewport => {
  const scale = Math.max(SMALLEST_OPENING_SCALE, scaleThatShowsAll(graph, canvas))
  const middle = centered(graph, canvas, scale)
  return {
    scale,
    x: Math.max(middle.x, FIT_MARGIN - graph.x * scale),
    y: Math.max(middle.y, FIT_MARGIN - graph.y * scale),
  }
}

const shiftToShow = (start: number, length: number, room: number) => {
  if (start < FIT_MARGIN / 2) return FIT_MARGIN / 2 - start
  const overflow = start + length - (room - FIT_MARGIN / 2)
  return overflow > 0 ? -Math.min(overflow, start - FIT_MARGIN / 2) : 0
}

/** Moves the graph only as far as needed to show `card`, a rectangle of the graph. */
export const viewportThatShows = (
  viewport: GraphViewport,
  card: Rectangle,
  canvas: Size,
): GraphViewport =>
  movedBy(viewport, {
    x: shiftToShow(viewport.x + card.x * viewport.scale, card.width * viewport.scale, canvas.width),
    y: shiftToShow(
      viewport.y + card.y * viewport.scale,
      card.height * viewport.scale,
      canvas.height,
    ),
  })
