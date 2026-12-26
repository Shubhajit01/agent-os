import type { JSX } from "@solidjs/web"
import { cva, type VariantProps } from "class-variance-authority"
import { Show } from "solid-js"

const emptyStateLook = cva("flex flex-col", {
  variants: {
    size: {
      default: "grow items-center justify-center gap-4 px-8 pb-16 text-center",
      compact: "items-stretch gap-3 rounded-xl border border-dashed border-zinc-200 px-3 py-3",
    },
  },
  defaultVariants: { size: "default" },
})

const emptyStateTitleLook = cva("font-medium", {
  variants: { size: { default: "text-base", compact: "text-sm" } },
  defaultVariants: { size: "default" },
})

/**
 * In the place of an empty list: what comes here, and the button that starts it. The default
 * size has no border and fills the rest of the page, with its content in the middle. Size
 * `compact` fits a narrow place such as the sidebar, and leaves out the drawing.
 */
export function EmptyState(
  props: VariantProps<typeof emptyStateLook> & {
    /** A small drawing of what comes here, made for this title. */
    drawing?: JSX.Element
    title: string
    action?: JSX.Element
  },
) {
  return (
    <div class={emptyStateLook({ size: props.size })}>
      <Show when={props.size !== "compact"}>{props.drawing}</Show>
      <p class={emptyStateTitleLook({ size: props.size })}>{props.title}</p>
      {props.action}
    </div>
  )
}
