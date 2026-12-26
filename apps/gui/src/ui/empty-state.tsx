import type { JSX } from "@solidjs/web"
import { cva, type VariantProps } from "class-variance-authority"
import { Show } from "solid-js"
import { ColorBands } from "./color-bands.tsx"

const emptyStateLook = cva("flex flex-col", {
  variants: {
    size: {
      default: "items-center gap-4 rounded-3xl border border-line px-8 py-20 text-center",
      compact: "items-stretch gap-3 rounded-xl bg-zinc-100/70 px-3 py-3",
    },
  },
  defaultVariants: { size: "default" },
})

const emptyStateTitleLook = cva("font-medium", {
  variants: { size: { default: "text-xl tracking-tight", compact: "text-sm" } },
  defaultVariants: { size: "default" },
})

/**
 * In the place of an empty list: what comes here, and the button that starts it, on soft color.
 * Size `compact` fits a narrow place such as the sidebar: plain gray, without the icon.
 */
export function EmptyState(
  props: VariantProps<typeof emptyStateLook> & {
    icon?: JSX.Element
    title: string
    action?: JSX.Element
  },
) {
  const look = () => emptyStateLook({ size: props.size })
  const titleAndAction = () => (
    <>
      <p class={emptyStateTitleLook({ size: props.size })}>{props.title}</p>
      {props.action}
    </>
  )
  return (
    <Show
      when={props.size === "compact"}
      fallback={
        <ColorBands class={look()}>
          <Show when={props.icon}>
            <span class="text-zinc-600">{props.icon}</span>
          </Show>
          {titleAndAction()}
        </ColorBands>
      }
    >
      <div class={look()}>{titleAndAction()}</div>
    </Show>
  )
}
