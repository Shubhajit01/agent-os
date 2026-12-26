import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
  Select as UnstyledSelect,
} from "@ui-sdk/solid/select"
import { cva } from "class-variance-authority"
import { For, Show } from "solid-js"
import type { SolarIconName } from "@/assets/icons/solar-icons.ts"
import { SolarIcon } from "./solar-icon.tsx"

const triggerLook = cva("focus-ring flex items-center gap-2 text-sm", {
  variants: {
    look: {
      outline: "h-9 rounded-2xl border border-zinc-200 bg-white px-3 hover:bg-zinc-100",
      quiet: "h-7 rounded-lg px-2 text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900",
    },
  },
  defaultVariants: { look: "outline" },
})

/**
 * One choice from a list that opens on a press. `quiet` has no border, for a row of choices
 * around a message box.
 */
export function Select<Value extends string>(props: {
  label: string
  look?: "outline" | "quiet"
  icon?: SolarIconName
  items: ReadonlyArray<{ readonly value: Value; readonly label: string }>
  value: Value | undefined
  onValueChange: (value: Value) => void
}) {
  return (
    <UnstyledSelect
      items={props.items.map((item) => ({ ...item }))}
      value={props.value ?? null}
      onValueChange={(value) => {
        if (value !== null) props.onValueChange(value as Value)
      }}
    >
      <SelectTrigger aria-label={props.label} class={triggerLook({ look: props.look })}>
        <Show when={props.icon}>{(icon) => <SolarIcon name={icon()} size={16} />}</Show>
        <SelectValue />
        <SolarIcon name="chevron-down" size={14} />
      </SelectTrigger>
      <SelectContent class="popup-motion max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1 text-sm text-zinc-900 shadow-lg outline-none">
        <For each={props.items} keyed={(item) => item.value}>
          {(item) => (
            <SelectItem
              value={item().value}
              class="flex h-8 cursor-pointer items-center gap-4 rounded-lg px-2 outline-none data-highlighted:bg-zinc-100"
            >
              <span class="grow">{item().label}</span>
              <SelectItemIndicator>
                <SolarIcon name="check" size={16} />
              </SelectItemIndicator>
            </SelectItem>
          )}
        </For>
      </SelectContent>
    </UnstyledSelect>
  )
}
