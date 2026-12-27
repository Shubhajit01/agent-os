import { createUniqueId } from "solid-js"
import type { ListGroupingChoice } from "@/lib/list-grouping.ts"
import { Label } from "@/ui/label.tsx"
import { Switch as OnOffSwitch } from "@/ui/switch.tsx"

/** The switch of a tab that can show its list in groups for each status. */
export function GroupByStatusSwitch(props: { grouping: ListGroupingChoice }) {
  const id = `group-by-status-${createUniqueId()}`
  return (
    <span class="flex items-center gap-2">
      <Label for={id}>Group by status</Label>
      <OnOffSwitch
        id={id}
        label="Group by status"
        checked={props.grouping.listGrouping() === "GroupedByStatus"}
        onCheckedChange={(isOn) =>
          isOn ? props.grouping.groupByStatus() : props.grouping.showInOneList()
        }
      />
    </span>
  )
}
