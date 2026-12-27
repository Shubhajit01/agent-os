import { Show } from "solid-js"
import { InfoTip } from "@/ui/info-tip.tsx"
import { SegmentedControl } from "@/ui/segmented-control.tsx"
import type { UsageViewChoice } from "../stores/usage-view-choice.ts"

const VIEW_ITEMS = [
  { value: "Tokens", label: "Tokens" },
  { value: "Limits", label: "Limits" },
] as const

export function UsageViewControl(props: { choice: UsageViewChoice }) {
  return (
    <div class="flex items-center gap-2">
      <SegmentedControl
        label="View"
        items={VIEW_ITEMS}
        value={props.choice.view()}
        onValueChange={(view) => props.choice.showView(view)}
      />
      <Show when={props.choice.view() === "Limits"}>
        <InfoTip
          label="Limits"
          text="The limits are of your account with each agent, so work in other apps counts too. The line on a bar shows what would be left at an even pace."
        />
      </Show>
    </div>
  )
}
