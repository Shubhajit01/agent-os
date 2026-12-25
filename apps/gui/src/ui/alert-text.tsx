import type { JSX } from "@solidjs/web"
import { cva, type VariantProps } from "class-variance-authority"

export const alertTextLook = cva("text-xs", {
  variants: {
    tone: { error: "text-red-700", warning: "text-amber-700" },
  },
  defaultVariants: { tone: "error" },
})

/** One line that says what went wrong; a screen reader says it at once. */
export function AlertText(props: VariantProps<typeof alertTextLook> & { children: JSX.Element }) {
  return (
    <span role="alert" class={alertTextLook({ tone: props.tone })}>
      {props.children}
    </span>
  )
}
