import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"

/** Rows that each open a page, stacked in one box with a line between them. */
export function LinkStack(props: { label: string; children: JSX.Element }) {
  return (
    <nav
      aria-label={props.label}
      class="flex w-full flex-col divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-xs"
    >
      {props.children}
    </nav>
  )
}

/**
 * One row of a `LinkStack`. The row is the link, so its text is the link's name. `actions` stand at
 * its end, beside the link, so a press on them does not open the page.
 */
export function LinkStackRow(props: {
  href: string
  actions?: JSX.Element
  children: JSX.Element
}) {
  const link = () => (
    <a
      href={props.href}
      class={[
        "focus-ring flex min-h-11 items-center gap-3 px-4 py-2.5 text-sm hover:bg-zinc-50",
        { "min-w-0 grow": props.actions !== undefined },
      ]}
    >
      {props.children}
    </a>
  )
  return (
    <Show when={props.actions} fallback={link()}>
      {(actions) => (
        <div class="flex flex-wrap items-center">
          {link()}
          <div class="flex shrink-0 items-center gap-2 pr-3">{actions()}</div>
        </div>
      )}
    </Show>
  )
}
