import type { JSX } from "@solidjs/web"
import { cva, type VariantProps } from "class-variance-authority"

const statusPillLook = cva("rounded-lg px-2 py-1 text-xs font-semibold tracking-wide", {
  variants: {
    tone: {
      orange: "bg-orange-50 text-orange-700",
      green: "bg-green-50 text-green-700",
      blue: "bg-blue-50 text-blue-700",
      violet: "bg-violet-50 text-violet-700",
      red: "bg-red-50 text-red-700",
      gray: "bg-zinc-100 text-zinc-600",
    },
  },
})

export type StatusPillTone = NonNullable<VariantProps<typeof statusPillLook>["tone"]>

/** The name of a status, in capitals, on its color. */
export function StatusPill(props: { tone: StatusPillTone; children: JSX.Element }) {
  return <span class={statusPillLook({ tone: props.tone })}>{props.children}</span>
}
