import type { JSX } from "@solidjs/web"
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/solid/scroll-area"
import { createUniqueId, Show } from "solid-js"
import { StatusDot, type StatusDotTone } from "./status-dot.tsx"

const BOARD_PLACE_CLASS = "h-0 min-h-96 grow"
const BOARD_COLUMNS_CLASS = "flex h-full gap-3"
const BOARD_COLUMN_CLASS =
  "flex min-w-52 flex-1 basis-0 flex-col overflow-hidden rounded-[18px] border border-zinc-200/80 bg-zinc-100/70"

/**
 * Columns side by side, such as one for each status. It fills the height that its page has left. Each
 * column scrolls on its own, and the board scrolls sideways when the columns do not fit.
 */
export function Board(props: { label: string; children: JSX.Element }) {
  return (
    <ScrollArea class={BOARD_PLACE_CLASS}>
      <ScrollAreaViewport role="region" aria-label={props.label} class="focus-ring size-full">
        <ScrollAreaContent class={BOARD_COLUMNS_CLASS}>{props.children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="horizontal" class="flex h-2 translate-y-3 p-0.5">
        <ScrollAreaThumb class="rounded-full bg-zinc-400" />
      </ScrollAreaScrollbar>
    </ScrollArea>
  )
}

/** One column: a soft gray card with its name and count on it, and its `BoardCard`s inside. */
export function BoardColumn(props: {
  name: string
  tone: StatusDotTone
  count: number
  children: JSX.Element
}) {
  const nameId = `board-column-${createUniqueId()}`
  return (
    <section aria-labelledby={nameId} class={BOARD_COLUMN_CLASS}>
      <div class="flex h-10 shrink-0 items-center gap-2 px-4 text-sm">
        <StatusDot tone={props.tone} />
        <h2 id={nameId} class="min-w-0 truncate font-medium text-zinc-700">
          {props.name}
        </h2>
        <span class="text-zinc-500 tabular-nums">{props.count}</span>
      </div>
      <ScrollArea class="min-h-0 grow">
        <ScrollAreaViewport class="focus-ring size-full rounded-[14px]">
          <ScrollAreaContent>
            <ul class="flex flex-col gap-1.5 px-1 pb-1">{props.children}</ul>
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar orientation="vertical" class="flex w-2 p-0.5">
          <ScrollAreaThumb class="rounded-full bg-zinc-400" />
        </ScrollAreaScrollbar>
      </ScrollArea>
    </section>
  )
}

/**
 * One item of a column. A press on it opens its page. The `footer` stands under the link, for links
 * and buttons of its own.
 */
export function BoardCard(props: { href: string; children: JSX.Element; footer?: JSX.Element }) {
  return (
    <li class="flex flex-col wrap-anywhere rounded-[14px] border border-zinc-200 bg-white shadow-xs hover:border-zinc-300">
      <a href={props.href} class="focus-ring flex flex-col gap-1 rounded-[14px] p-3">
        {props.children}
      </a>
      <Show when={props.footer}>
        <div class="flex flex-wrap items-center justify-between gap-2 px-3 pb-3">
          {props.footer}
        </div>
      </Show>
    </li>
  )
}

/** The columns of a `Board` while its cards load. */
export function BoardLoading(props: { columnCount: number }) {
  return (
    <div class={["late-appearance overflow-hidden", BOARD_PLACE_CLASS, BOARD_COLUMNS_CLASS]}>
      {Array.from({ length: props.columnCount }, () => (
        <div class={BOARD_COLUMN_CLASS} />
      ))}
    </div>
  )
}
