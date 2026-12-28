import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"
import { InfoTip } from "./info-tip.tsx"

/**
 * The top of a page: its title, an optional `InfoTip` about the page, and at the right the
 * page's one main action. `lead` is a subheading that adds information the title does not give.
 */
export function PageHeader(props: {
  title: string
  info?: string
  lead?: JSX.Element
  actions?: JSX.Element
  /** For a page that is one centered card. */
  isCentered?: boolean
}) {
  return (
    <div
      class={[
        "flex flex-wrap items-end gap-4",
        props.isCentered ? "justify-center" : "justify-between",
      ]}
    >
      <div class={["flex flex-col gap-2", props.isCentered && "items-center text-center"]}>
        <div class="flex items-center gap-2">
          <h1 class="text-3xl font-semibold tracking-tight">{props.title}</h1>
          <Show when={props.info}>{(info) => <InfoTip label={props.title} text={info()} />}</Show>
        </div>
        <Show when={props.lead}>
          <p class="text-base text-zinc-600">{props.lead}</p>
        </Show>
      </div>
      {props.actions}
    </div>
  )
}

/** The height of `PageTop`'s title row. The sidebar's logo row has it too, so the two line up. */
export const PAGE_TOP_ROW_HEIGHT = "h-15"

/**
 * The top of a page beside the sidebar: the title in a row as high as the sidebar's logo row, so that
 * the two line up, and under it the page's `tabs`. It goes from edge to edge, with a thin line under it.
 * The page's content under it starts at the same left edge as the title, and scrolls under it: the top
 * stays in place. `title` is `undefined` while the app does not know it.
 */
export function PageTop(props: {
  title: string | undefined
  icon?: JSX.Element
  tabs?: JSX.Element
  /** Controls at the right end of the title row. */
  actions?: JSX.Element
}) {
  return (
    <header class="sticky top-0 z-10 flex shrink-0 flex-col border-b border-line bg-white px-8">
      <div class={["flex min-w-0 items-center gap-3", PAGE_TOP_ROW_HEIGHT]}>
        {props.icon}
        <Show when={props.title}>
          <h1 class="min-w-0 truncate text-2xl font-semibold tracking-tight">{props.title}</h1>
        </Show>
        <div class="ml-auto flex shrink-0 items-center gap-2">{props.actions}</div>
      </div>
      {props.tabs}
    </header>
  )
}

/** The title of a part of a page. `id` lets the part name itself with `aria-labelledby`. */
export function SectionHeading(props: { id?: string; children: JSX.Element }) {
  return (
    <h2 id={props.id} class="text-xl font-semibold tracking-tight">
      {props.children}
    </h2>
  )
}
