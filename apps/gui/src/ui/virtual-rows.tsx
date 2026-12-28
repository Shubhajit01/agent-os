import type { JSX } from "@solidjs/web"
import { type Accessor, createMemo, createSignal, For, onSettled } from "solid-js"

/** The height of a `ListRow`, until the first row on the page says its own. */
const ROW_HEIGHT_AT_FIRST_PX = 56

/** Rows above and below the window, so that a fast scroll shows no empty place. */
const EXTRA_ROWS = 10

/** Before the list is measured: more rows than a tall window shows. */
const ROWS_AT_FIRST = 30

/** Which rows of the list are in the window. All rows have the height of the first one. */
function createRowWindow(rowCount: () => number) {
  const [rowHeight, setRowHeight] = createSignal(ROW_HEIGHT_AT_FIRST_PX)
  const [inWindow, setInWindow] = createSignal({ first: 0, end: ROWS_AT_FIRST })

  const measure = (list: HTMLElement) => {
    const measuredHeight = list.firstElementChild?.firstElementChild?.getBoundingClientRect().height
    const height = measuredHeight || rowHeight()
    const { top } = list.getBoundingClientRect()
    const first = Math.max(0, Math.floor(-top / height) - EXTRA_ROWS)
    const end = Math.max(0, Math.ceil((window.innerHeight - top) / height) + EXTRA_ROWS)
    setRowHeight(height)
    setInWindow((before) =>
      before.first === first && before.end === end ? before : { first, end },
    )
  }

  /** Measures again after a scroll, and when something on the page moves the list. */
  const followTheWindow = (list: HTMLElement) => {
    const measureAgain = () => measure(list)
    const observer = new ResizeObserver(measureAgain)
    for (let above: HTMLElement | null = list; above !== null; above = above.parentElement) {
      observer.observe(above)
    }
    window.addEventListener("scroll", measureAgain, { capture: true, passive: true })
    window.addEventListener("resize", measureAgain)
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", measureAgain, { capture: true })
      window.removeEventListener("resize", measureAgain)
    }
  }

  /** A list that got shorter than the window's place shows its last rows. */
  const first = createMemo(() =>
    Math.min(inWindow().first, Math.max(0, rowCount() - ROWS_AT_FIRST)),
  )
  const end = createMemo(() => Math.min(rowCount(), inWindow().end))
  return { first, end, rowHeight, followTheWindow }
}

/**
 * The rows of a long list, of which only the ones in the window are on the page, so a list of
 * thousands opens and scrolls as fast as a short one. All rows must have the same height. The
 * browser's find on page sees only those rows, so such a list needs a search of its own.
 */
export function VirtualRows<Row>(props: {
  rows: ReadonlyArray<Row>
  keyOf: (row: Row) => string
  children: (row: Accessor<Row>) => JSX.Element
}) {
  const rowWindow = createRowWindow(() => props.rows.length)
  let list!: HTMLDivElement
  onSettled(() => rowWindow.followTheWindow(list))
  return (
    <div
      ref={list}
      class="[overflow-anchor:none]"
      style={{ height: `${props.rows.length * rowWindow.rowHeight()}px` }}
    >
      <div style={{ transform: `translateY(${rowWindow.first() * rowWindow.rowHeight()}px)` }}>
        <For each={props.rows.slice(rowWindow.first(), rowWindow.end())} keyed={props.keyOf}>
          {(row) => props.children(row)}
        </For>
      </div>
    </div>
  )
}
