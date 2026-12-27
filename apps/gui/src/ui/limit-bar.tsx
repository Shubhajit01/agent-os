import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/solid/progress"
import { cva, type VariantProps } from "class-variance-authority"
import { Show } from "solid-js"

const fillLook = cva("h-full rounded-lg", {
  variants: { color: { zinc: "bg-zinc-300", orange: "bg-[#D97757]", indigo: "bg-indigo-400" } },
  defaultVariants: { color: "zinc" },
})

const trackLook = cva(
  "h-9 overflow-hidden rounded-lg bg-[repeating-linear-gradient(135deg,var(--color-zinc-200)_0_1px,transparent_1px_6px)]",
  { variants: { isReached: { true: "bg-red-100" } } },
)

/**
 * A thick bar: how much of a limit is left, from 0 to 100. The hatched part is used, and red when the
 * limit is reached, because then nothing is left to color. `mark` is a line at a place to compare with,
 * and `note` sits on the bar.
 */
export function LimitBar(
  props: {
    label: string
    left: number
    mark?: number | undefined
    note?: string | undefined
    noteTitle?: string | undefined
    isReached?: boolean | undefined
  } & VariantProps<typeof fillLook>,
) {
  return (
    <div class="relative w-full">
      <Progress aria-label={props.label} value={props.left} max={100} class="w-full">
        <ProgressTrack class={trackLook({ isReached: props.isReached })}>
          <ProgressIndicator class={fillLook({ color: props.color })} />
        </ProgressTrack>
      </Progress>
      <Show when={props.mark !== undefined}>
        <span
          aria-hidden="true"
          class="absolute top-1.5 bottom-1.5 w-0.5 -translate-x-1/2 rounded-full bg-zinc-900"
          style={{ left: `${props.mark}%` }}
        />
      </Show>
      <Show when={props.note}>
        {(note) => (
          <span
            title={props.noteTitle}
            class="absolute top-1/2 left-3 -translate-y-1/2 rounded-md border border-line bg-white px-2 py-0.5 text-xs tabular-nums"
          >
            {note()}
          </span>
        )}
      </Show>
    </div>
  )
}
