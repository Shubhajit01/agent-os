import { requirementDisplayName } from "@agent-os/domain"
import { For } from "solid-js"
import { SpentAmount } from "@/components/spent-amount.tsx"
import { createGroupFolding } from "@/lib/group-folding.ts"
import { projectHomeRequirementPanelPath } from "@/lib/screen-paths.ts"
import { CollapsibleGroup } from "@/ui/collapsible-group.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import type { StatusPillTone } from "@/ui/status-pill.tsx"
import {
  type RequirementGroup,
  type RequirementGroupName,
  type RequirementRow,
  requirementNote,
  requirementProgress,
} from "../utils/requirement-groups.ts"
import { RequirementRowActions } from "./requirement-row-actions.tsx"

const GROUP_LABEL: Record<RequirementGroupName, string> = {
  WaitingForYou: "Waiting for you",
  OnTrack: "On track",
  Done: "Done",
}

const GROUP_TONE: Record<RequirementGroupName, StatusPillTone> = {
  WaitingForYou: "orange",
  OnTrack: "green",
  Done: "gray",
}

function RequirementRowLink(props: { row: RequirementRow }) {
  return (
    <ListRow
      href={projectHomeRequirementPanelPath(props.row.project.id, props.row.requirement.id)}
      class="grid-cols-[minmax(0,1fr)_auto]"
      actions={<RequirementRowActions row={props.row} />}
    >
      <span class="flex min-w-0 flex-col gap-0.5">
        <span class="truncate text-sm">{requirementDisplayName(props.row.requirement)}</span>
        <span class="text-xs text-zinc-500">{requirementNote(props.row)}</span>
      </span>
      <span class="flex flex-col items-end gap-0.5 text-xs whitespace-nowrap text-zinc-500">
        <span>{requirementProgress(props.row)}</span>
        <SpentAmount on={{ requirement: props.row.requirement.id }} />
      </span>
    </ListRow>
  )
}

/** A project's Home: its requirements, grouped by what they wait for. A group folds on a click on its name. */
export function RequirementGroupList(props: { groups: ReadonlyArray<RequirementGroup> }) {
  const folding = createGroupFolding<RequirementGroupName>(["Done"])
  return (
    <section aria-labelledby="home-requirements-heading" class="flex flex-col gap-2">
      <div class="mb-1">
        <SectionHeading id="home-requirements-heading">Requirements</SectionHeading>
      </div>
      <For each={props.groups} keyed={(group) => group.name}>
        {(group) => (
          <CollapsibleGroup
            name={GROUP_LABEL[group().name]}
            tone={GROUP_TONE[group().name]}
            count={`${group().rows.length}`}
            open={!folding.isFolded(group().name)}
            onOpenChange={() => folding.toggleFolding(group().name)}
          >
            <For each={group().rows} keyed={(row) => row.requirement.id}>
              {(row) => <RequirementRowLink row={row()} />}
            </For>
          </CollapsibleGroup>
        )}
      </For>
    </section>
  )
}
