import { For } from "solid-js"

/** How many steps are ready, in words and as one short bar for each step. */
export function StepCount(props: { ready: number; total: number }) {
  const steps = () => Array.from({ length: props.total }, (_, index) => index)
  return (
    <div class="flex items-center justify-between gap-4">
      <p role="status" class="text-sm text-zinc-600 tabular-nums">
        {props.ready} of {props.total} ready
      </p>
      <span aria-hidden="true" class="flex gap-1">
        <For each={steps()}>
          {(step) => (
            <span
              class={[
                "h-1 w-6 rounded-full transition-colors duration-250 ease-out",
                step < props.ready ? "bg-running" : "bg-zinc-200",
              ]}
            />
          )}
        </For>
      </span>
    </div>
  )
}
