import {
  SegmentedControl as UnstyledSegmentedControl,
  SegmentedControlItem as UnstyledSegmentedControlItem,
} from "@ui-sdk/solid/segmented-control"
import { For } from "solid-js"

/** One choice of two or three, in one row. */
export function SegmentedControl<Value extends string>(props: {
  label: string
  items: ReadonlyArray<{ readonly value: Value; readonly label: string }>
  value: Value
  onValueChange: (value: Value) => void
  disabled?: boolean
}) {
  return (
    <UnstyledSegmentedControl<Value>
      aria-label={props.label}
      value={props.value}
      onValueChange={(value) => {
        if (value !== null) props.onValueChange(value)
      }}
      disabled={props.disabled ?? false}
      class="inline-flex gap-1"
    >
      <For each={props.items}>
        {(item) => (
          <UnstyledSegmentedControlItem
            value={item.value}
            class="focus-ring flex h-8 cursor-pointer items-center rounded-lg border border-zinc-200 px-3 text-sm text-zinc-700 data-checked:border-zinc-900 data-checked:bg-zinc-900 data-checked:font-medium data-checked:text-white data-disabled:opacity-50"
          >
            {item.label}
          </UnstyledSegmentedControlItem>
        )}
      </For>
    </UnstyledSegmentedControl>
  )
}
