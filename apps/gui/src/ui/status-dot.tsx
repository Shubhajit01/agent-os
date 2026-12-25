import { cva, type VariantProps } from "class-variance-authority"
import { Show } from "solid-js"

const statusDotLook = cva("size-2 shrink-0 rounded-full", {
  variants: {
    tone: {
      brand: "bg-brand",
      amber: "bg-amber-500",
      green: "bg-running",
      blue: "bg-blue-500",
      violet: "bg-violet-500",
      gray: "bg-zinc-300",
    },
    pulsing: { true: "animate-pulse", false: "" },
  },
})

export type StatusDotTone = NonNullable<VariantProps<typeof statusDotLook>["tone"]>

/** A dot in the color of a status. Give it a `label` when no text beside it says the same. */
export function StatusDot(props: { tone: StatusDotTone; pulsing?: boolean; label?: string }) {
  const look = () => statusDotLook({ tone: props.tone, pulsing: props.pulsing ?? false })
  return (
    <Show when={props.label} fallback={<span aria-hidden="true" class={look()} />}>
      {(label) => <span role="img" aria-label={label()} class={look()} />}
    </Show>
  )
}
