import type { JSX } from "@solidjs/web"
import { cva } from "class-variance-authority"
import { Show } from "solid-js"
import { NOT_PAINTED_FAR_FROM_SCREEN } from "./far-from-screen.ts"

const listRowLook = cva("flex min-h-14 items-center border-t border-zinc-100", {
  variants: { opensPage: { true: "hover:bg-zinc-50", false: "" } },
})

/** Decision: on the cells, not on the row: the containment would cut off the focus ring of the link. */
const cellsLook = cva(
  `grid min-w-0 grow items-center gap-4 self-stretch px-3 py-2 ${NOT_PAINTED_FAR_FROM_SCREEN}`,
  {
    variants: { opensPage: { true: "focus-ring", false: "" } },
  },
)

/**
 * One row of a list. With `href` the row is a link. `class` gives the grid columns. `actions` stand
 * at the end of the row, beside the link, so a press on them does not open the page.
 */
export function ListRow(props: {
  href?: string | undefined
  class: string
  actions?: JSX.Element
  children: JSX.Element
}) {
  return (
    <Show
      when={props.href}
      fallback={
        <div class={listRowLook({ opensPage: false })}>
          <div class={[cellsLook({ opensPage: false }), props.class]}>{props.children}</div>
          {props.actions}
        </div>
      }
    >
      {(href) => (
        <div class={listRowLook({ opensPage: true })}>
          <a href={href()} class={[cellsLook({ opensPage: true }), props.class]}>
            {props.children}
          </a>
          {props.actions}
        </div>
      )}
    </Show>
  )
}
