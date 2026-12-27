import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/solid/progress"
import { cva, type VariantProps } from "class-variance-authority"

const indicatorLook = cva(
  "h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none",
  {
    variants: { tone: { normal: "bg-zinc-900", near: "bg-amber-500", reached: "bg-red-600" } },
    defaultVariants: { tone: "normal" },
  },
)

/**
 * How far work is, or how much of a limit is used, from 0 to `max`. The `tone` warns `near` a limit and
 * when it is `reached`. For work with no known end, use a `Spinner`.
 */
export function ProgressBar(
  props: { label: string; value: number; max: number } & VariantProps<typeof indicatorLook>,
) {
  return (
    <Progress aria-label={props.label} value={props.value} max={props.max} class="w-full">
      <ProgressTrack class="h-1.5 overflow-hidden rounded-full bg-zinc-200">
        <ProgressIndicator class={indicatorLook({ tone: props.tone })} />
      </ProgressTrack>
    </Progress>
  )
}
