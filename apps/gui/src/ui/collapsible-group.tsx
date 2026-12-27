import type { JSX } from "@solidjs/web"
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/solid/collapsible"
import { SolarIcon } from "./solar-icon.tsx"
import { StatusPill, type StatusPillTone } from "./status-pill.tsx"

const FOLDING_PANEL_CLASS =
  "h-(--collapsible-panel-height) overflow-clip [overflow-clip-margin:4px] transition-[height,opacity] duration-200 ease-out data-starting-style:h-0 data-starting-style:opacity-0 data-ending-style:h-0 data-ending-style:opacity-0 data-ending-style:duration-150 motion-reduce:transition-opacity"

function FoldingChevron() {
  return (
    <span class="text-zinc-500 transition-transform duration-200 ease-out motion-reduce:transition-none group-data-closed:-rotate-90">
      <SolarIcon name="chevron-down" size={16} />
    </span>
  )
}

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
        <FoldingChevron />
        <StatusPill tone={props.tone}>{props.name}</StatusPill>
        <span class="text-xs text-zinc-500">{props.count}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel class={FOLDING_PANEL_CLASS}>{props.children}</CollapsiblePanel>
    </Collapsible>
  )
}

/**
 * One part of a detail panel: a soft gray card with the title on it, and the content in a white card
 * inside, as in a `ComposerFrame`. A press on the title shows or hides the content. `titleIcon` stands
 * before the title, such as a `Spinner` while the part changes.
 */
export function CollapsibleCard(props: {
  title: string
  titleIcon?: JSX.Element
  open: boolean
  onOpenChange: (open: boolean) => void
  children: JSX.Element
}) {
  return (
    <Collapsible
      role="region"
      aria-label={props.title}
      open={props.open}
      onOpenChange={(open) => props.onOpenChange(open)}
      class="flex flex-col rounded-[18px] border border-zinc-200/80 bg-zinc-100/70 p-1"
    >
      <CollapsibleTrigger class="group focus-ring flex h-9 items-center gap-2 rounded-[14px] px-3 text-left text-sm font-medium text-zinc-700">
        {props.titleIcon}
        <span class="min-w-0 grow truncate">{props.title}</span>
        <FoldingChevron />
      </CollapsibleTrigger>
      <CollapsiblePanel class={FOLDING_PANEL_CLASS}>
        <div class="rounded-[14px] border border-zinc-200 bg-white px-4 py-3 text-sm shadow-xs">
          {props.children}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}
