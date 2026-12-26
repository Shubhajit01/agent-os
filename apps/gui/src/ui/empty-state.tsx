import type { JSX } from "@solidjs/web"
import { cva, type VariantProps } from "class-variance-authority"
import { Show } from "solid-js"

const emptyStateLook = cva("flex flex-col rounded-2xl border border-dashed border-zinc-200", {
  variants: {
    size: {
      default: "items-center gap-4 px-8 py-12 text-center",
      compact: "items-stretch gap-3 rounded-xl px-3 py-3",
    },
  },
  defaultVariants: { size: "default" },
})

const emptyStateTitleLook = cva("font-medium", {
  variants: { size: { default: "text-base", compact: "text-sm" } },
  defaultVariants: { size: "default" },
})

const emptyStateTextLook = cva("text-zinc-600", {
  variants: { size: { default: "max-w-100 text-sm", compact: "text-xs leading-5" } },
  defaultVariants: { size: "default" },
})

/**
 * In the place of an empty list: what comes here, and the button that starts it. Add `text` only
 * when the user cannot act without it. Size `compact`
 * fits a narrow place such as the sidebar, and leaves out the icon.
 */
export function EmptyState(
  props: VariantProps<typeof emptyStateLook> & {
    icon?: JSX.Element
    title: string
    text?: string
    action?: JSX.Element
  },
) {
  return (
    <div class={emptyStateLook({ size: props.size })}>
      <Show when={props.size !== "compact" && props.icon}>
        <span class="text-zinc-400">{props.icon}</span>
      </Show>
      <div class="flex flex-col gap-1">
        <p class={emptyStateTitleLook({ size: props.size })}>{props.title}</p>
        <Show when={props.text}>
          <p class={emptyStateTextLook({ size: props.size })}>{props.text}</p>
        </Show>
      </div>
      {props.action}
    </div>
  )
}
