import { type Accessor, createEffect, createMemo, createSignal } from "solid-js"

/** More rows than a tall window shows, and few enough to make in one frame. */
export const ROWS_IN_FIRST_STEP = 40
export const ROWS_IN_EACH_NEXT_STEP = 100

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
 * The rows of a long list, a part at a time: the first screen at once, then more after each paint,
 * so a press on a tab shows its list at once. Every row arrives without a scroll, so find on page
 * and the scrollbar work as with the whole list.
 *
 * Decision: not a virtual list, which would take rows off the page again and so lose find on page.
 */
export function createRowsShownInSteps<Row>(
  rows: Accessor<ReadonlyArray<Row>>,
  afterNextPaint: (then: () => void) => () => void = callAfterNextPaint,
): Accessor<ReadonlyArray<Row>> {
  const [shownCount, setShownCount] = createSignal(ROWS_IN_FIRST_STEP)
  createEffect(
    () => ({ shown: shownCount(), hasMore: shownCount() < rows().length }),
    ({ shown, hasMore }) =>
      hasMore ? afterNextPaint(() => setShownCount(shown + ROWS_IN_EACH_NEXT_STEP)) : undefined,
  )
  return createMemo(() => (rows().length <= shownCount() ? rows() : rows().slice(0, shownCount())))
}
