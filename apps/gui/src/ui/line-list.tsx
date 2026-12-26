import type { JSX } from "@solidjs/web"
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js"
import { Button } from "./button.tsx"

const LINE_HEIGHT_PX = 20

/** Lines above and below the visible ones, so that a fast scroll shows no empty place. */
const EXTRA_LINES = 20

const MEASURED_CHARACTERS = 100

/** Which lines are in view, and whether the end is: then a new line scrolls into view. */
function createLineWindow(lineCount: () => number) {
  const [scrollTop, setScrollTop] = createSignal(0)
  const [viewHeight, setViewHeight] = createSignal(0)
  const [isAtEnd, setIsAtEnd] = createSignal(true)
  let list: HTMLElement | undefined

  const readPlace = () => {
    if (list === undefined) return
    setScrollTop(list.scrollTop)
    setViewHeight(list.clientHeight)
    setIsAtEnd(list.scrollTop + list.clientHeight >= list.scrollHeight - LINE_HEIGHT_PX)
  }
  const goToEnd = () => {
    if (list !== undefined) list.scrollTop = list.scrollHeight
    readPlace()
  }

  const firstLine = createMemo(() =>
    Math.max(0, Math.floor(scrollTop() / LINE_HEIGHT_PX) - EXTRA_LINES),
  )
  const lastLine = createMemo(() =>
    Math.min(lineCount(), Math.ceil((scrollTop() + viewHeight()) / LINE_HEIGHT_PX) + EXTRA_LINES),
  )
  const visibleLines = createMemo(() =>
    Array.from({ length: Math.max(0, lastLine() - firstLine()) }, (_, n) => firstLine() + n),
  )

  return {
    setList: (element: HTMLElement) => {
      list = element
    },
    firstLine,
    visibleLines,
    isAtEnd,
    readPlace,
    goToEnd,
  }
}

/**
 * A long list of lines of text, such as a log, in a dark box that fills its place. Only the lines in
 * view are in the page, so a hundred thousand lines scroll as fast as ten. Every line has the same
 * height and one row: the caller cuts long text to `onWidthChange`, the count of characters that
 * fit. A line that is wider all the same, such as Japanese text, scrolls sideways. The list stays at its end while new lines come, until the user scrolls up.
 */
export function LineList(props: {
  label: string
  goToEndLabel: string
  lineCount: number
  onWidthChange: (charactersPerLine: number) => void
  /** One line, by its place in the list. */
  children: (index: number) => JSX.Element
}) {
  const lineWindow = createLineWindow(() => props.lineCount)
  let list!: HTMLDivElement
  let ruler!: HTMLSpanElement

  const measureWidth = () => {
    // Not `getBoundingClientRect`: a dialog that still grows has a scale, which that includes.
    const characterWidth = ruler.offsetWidth / MEASURED_CHARACTERS
    const { paddingLeft, paddingRight } = getComputedStyle(list)
    const textWidth =
      list.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight)
    if (characterWidth > 0) props.onWidthChange(Math.floor(textWidth / characterWidth))
  }

  onSettled(() => {
    const measureAgain = () => {
      const wasAtEnd = lineWindow.isAtEnd()
      measureWidth()
      if (wasAtEnd) lineWindow.goToEnd()
      else lineWindow.readPlace()
    }
    const observer = new ResizeObserver(measureAgain)
    observer.observe(list)
    // The ruler gets another width when the font arrives after it.
    observer.observe(ruler)
    return () => observer.disconnect()
  })

  createEffect(
    () => ({ lineCount: props.lineCount, isAtEnd: lineWindow.isAtEnd() }),
    ({ isAtEnd }) => {
      if (isAtEnd) lineWindow.goToEnd()
    },
  )

  return (
    <div class="relative flex min-h-0 grow bg-zinc-900 font-mono text-xs leading-5 text-zinc-200">
      <div
        ref={(element) => {
          list = element
          lineWindow.setList(element)
        }}
        role="log"
        aria-live="off"
        aria-label={props.label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys scroll the list only when it can get focus
        tabindex="0"
        onScroll={() => lineWindow.readPlace()}
        class="min-w-0 grow overflow-x-auto overflow-y-scroll px-5 outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-inset"
      >
        <span ref={ruler} aria-hidden="true" class="invisible absolute">
          {"0".repeat(MEASURED_CHARACTERS)}
        </span>
        <div style={{ height: `${props.lineCount * LINE_HEIGHT_PX}px` }}>
          <div
            class="w-max"
            style={{ transform: `translateY(${lineWindow.firstLine() * LINE_HEIGHT_PX}px)` }}
          >
            <For each={lineWindow.visibleLines()}>
              {(index) => <div class="h-5 whitespace-pre">{props.children(index)}</div>}
            </For>
          </div>
        </div>
      </div>
      <Show when={!lineWindow.isAtEnd()}>
        <Button
          class="absolute right-8 bottom-4 font-sans text-zinc-900"
          onClick={() => lineWindow.goToEnd()}
        >
          {props.goToEndLabel}
        </Button>
      </Show>
    </div>
  )
}
