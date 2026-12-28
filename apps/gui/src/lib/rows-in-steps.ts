import { type Accessor, createEffect, createMemo, createSignal } from "solid-js"

/** More rows than a tall window shows, and few enough to make in one frame. */
export const ROWS_IN_FIRST_STEP = 40
const ROWS_IN_EACH_NEXT_STEP = 100

/** Calls `then` when the browser painted what is on the page now. Returns how to cancel it. */
const callAfterNextPaint = (then: () => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(then)
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

/**
 * The cards of a board column, a part at a time: the first screen at once, then more after each
 * paint, so a press shows the board at once.
 *
 * Decision: not `VirtualRows`, because the cards have different heights.
 */
export function createRowsShownInSteps<Row>(
  rows: Accessor<ReadonlyArray<Row>>,
): Accessor<ReadonlyArray<Row>> {
  const [shownCount, setShownCount] = createSignal(ROWS_IN_FIRST_STEP)
  createEffect(
    () => ({ shown: shownCount(), hasMore: shownCount() < rows().length }),
    ({ shown, hasMore }) =>
      hasMore ? callAfterNextPaint(() => setShownCount(shown + ROWS_IN_EACH_NEXT_STEP)) : undefined,
  )
  return createMemo(() => (rows().length <= shownCount() ? rows() : rows().slice(0, shownCount())))
}
