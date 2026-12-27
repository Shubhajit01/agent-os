import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/solid/progress"

/** How far work is, from 0 to `max`. For work with no known end, use a `Spinner`. */
export function ProgressBar(props: { label: string; value: number; max: number }) {
  return (
    <Progress aria-label={props.label} value={props.value} max={props.max} class="w-full">
      <ProgressTrack class="h-1.5 overflow-hidden rounded-full bg-zinc-200">
        <ProgressIndicator class="h-full rounded-full bg-zinc-900 transition-[width] duration-300 ease-out motion-reduce:transition-none" />
      </ProgressTrack>
    </Progress>
  )
}
