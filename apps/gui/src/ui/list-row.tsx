import type { JSX } from "@solidjs/web"
import { cva } from "class-variance-authority"
import { Show } from "solid-js"

const listRowLook = cva("grid min-h-14 items-center gap-4 border-t border-zinc-100 px-3 py-2", {
  variants: { opensPage: { true: "focus-ring hover:bg-zinc-50", false: "" } },
})

/** One row of a list. With `href` the row is a link. `class` gives the grid columns. */
export function ListRow(props: {
  href?: string | undefined
  class: string
  children: JSX.Element
}) {
  return (
    <Show
      when={props.href}
      fallback={
        <div class={[listRowLook({ opensPage: false }), props.class]}>{props.children}</div>
      }
    >
      {(href) => (
        <a href={href()} class={[listRowLook({ opensPage: true }), props.class]}>
          {props.children}
        </a>
      )}
    </Show>
  )
}
