import type { JSX } from "@solidjs/web"
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/solid/collapsible"
import { SolarIcon } from "./solar-icon.tsx"
import { StatusPill, type StatusPillTone } from "./status-pill.tsx"

/** A group of a list under its name and count. A press on the name shows or hides the group. */
export function CollapsibleGroup(props: {
  name: string
  tone: StatusPillTone
  count: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: JSX.Element
}) {
  return (
    <Collapsible
      role="region"
      aria-label={props.name}
      open={props.open}
      onOpenChange={(open) => props.onOpenChange(open)}
      class="flex flex-col"
    >
      <CollapsibleTrigger class="group focus-ring flex items-center gap-2 py-2 text-left">
        <span class="text-zinc-500 group-data-closed:-rotate-90">
          <SolarIcon name="chevron-down" size={16} />
        </span>
        <StatusPill tone={props.tone}>{props.name}</StatusPill>
        <span class="text-xs text-zinc-500">{props.count}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>{props.children}</CollapsiblePanel>
    </Collapsible>
  )
}
