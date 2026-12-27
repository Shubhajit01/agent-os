import { type ProjectId, requirementDisplayName } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Loading, Show } from "solid-js"
import { MessageToRequirementDrawing } from "@/components/empty-state-drawings.tsx"
import { GroupedListLoading } from "@/components/grouped-list-loading.tsx"
import { SpentAmount } from "@/components/spent-amount.tsx"
import { createGroupFolding } from "@/lib/group-folding.ts"
import { projectRequirementPanelPath } from "@/lib/screen-paths.ts"
import { CollapsibleGroup } from "@/ui/collapsible-group.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { Label } from "@/ui/label.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { StatusDot, type StatusDotTone } from "@/ui/status-dot.tsx"
import type { StatusPillTone } from "@/ui/status-pill.tsx"
import { Switch as OnOffSwitch } from "@/ui/switch.tsx"
import { createRequirementOverview } from "../api/requirement-overview.ts"
import { createRequirementListGrouping } from "../stores/requirement-list-grouping.ts"
import {
  type RequirementRow,
  requirementNote,
  requirementProgress,
} from "../utils/requirement-groups.ts"
import {
  groupRequirementsOfProject,
  type RequirementsTabGroup,
  type RequirementsTabGroupName,
  requirementsInOneList,
  tabGroupOfRequirement,
} from "../utils/requirements-tab-groups.ts"
import { RequirementRowActions } from "./requirement-row-actions.tsx"

const GROUP_LABEL: Record<RequirementsTabGroupName, string> = {
  WaitingForYou: "Waiting for you",
  Building: "On track",
  Draft: "Draft",
  BeingPlanned: "Planning",
  Done: "Done",
}

const GROUP_PILL_TONE: Record<RequirementsTabGroupName, StatusPillTone> = {
  WaitingForYou: "orange",
  Building: "green",
  Draft: "gray",
  BeingPlanned: "violet",
  Done: "blue",
}

const GROUP_DOT_TONE: Record<RequirementsTabGroupName, StatusDotTone> = {
  WaitingForYou: "amber",
  Building: "green",
  Draft: "gray",
  BeingPlanned: "violet",
  Done: "blue",
}

const ROW_COLUMNS = "grid-cols-[16px_minmax(0,1fr)_140px_100px]"

function RequirementTableRow(props: { row: RequirementRow; dotTone: StatusDotTone }) {
  return (
    <ListRow
      href={projectRequirementPanelPath(props.row.project.id, props.row.requirement.id)}
      class={ROW_COLUMNS}
      actions={<RequirementRowActions row={props.row} />}
    >
      <StatusDot tone={props.dotTone} />
      <span class="flex min-w-0 flex-col">
        <span class="truncate text-sm font-medium">
          {requirementDisplayName(props.row.requirement)}
        </span>
        <span class="truncate text-xs text-zinc-500">{requirementNote(props.row)}</span>
      </span>
      <span class="text-sm whitespace-nowrap text-zinc-600">{requirementProgress(props.row)}</span>
      <span class="truncate text-right text-sm text-zinc-600 tabular-nums">
        <SpentAmount on={{ requirement: props.row.requirement.id }} />
      </span>
    </ListRow>
  )
}

function RequirementTable(props: { rows: ReadonlyArray<RequirementRow> }) {
  return (
    <>
      <div class={`grid ${ROW_COLUMNS} gap-4 py-2 pr-13 pl-3 text-xs text-zinc-400`}>
        <span />
        <span>Name</span>
        <span>Tasks</span>
        <span class="text-right">Spent</span>
      </div>
      <For each={props.rows} keyed={(row) => row.requirement.id}>
        {(row) => (
          <RequirementTableRow
            row={row()}
            dotTone={GROUP_DOT_TONE[tabGroupOfRequirement(row()) ?? "Building"]}
          />
        )}
      </For>
    </>
  )
}

function GroupByStateSwitch(props: { grouping: ReturnType<typeof createRequirementListGrouping> }) {
  return (
    <span class="flex items-center gap-2">
      <Label for="group-requirements-by-state">Group by status</Label>
      <OnOffSwitch
        id="group-requirements-by-state"
        label="Group by status"
        checked={props.grouping.requirementListGrouping() === "GroupedByState"}
        onCheckedChange={(isOn) =>
          isOn ? props.grouping.groupByState() : props.grouping.showInOneList()
        }
      />
    </span>
  )
}

function RequirementsTabGroupSection(props: {
  group: RequirementsTabGroup
  folded: boolean
  toggleFolding: () => void
}) {
  const count = () =>
    `${props.group.rows.length} ${props.group.rows.length === 1 ? "requirement" : "requirements"}`
  return (
    <CollapsibleGroup
      name={GROUP_LABEL[props.group.name]}
      tone={GROUP_PILL_TONE[props.group.name]}
      count={`· ${count()}`}
      open={!props.folded}
      onOpenChange={() => props.toggleFolding()}
    >
      <Show when={props.group.rows.length > 0}>
        <RequirementTable rows={props.group.rows} />
      </Show>
    </CollapsibleGroup>
  )
}

/**
 * A project's Requirements tab: its requirements, grouped by what happens next, and
 * `newRequirementButton`, the tab's one main action.
 */
export function ProjectRequirementsOverview(props: {
  project: ProjectId
  newRequirementButton: JSX.Element
}) {
  const overview = createRequirementOverview()
  const grouping = createRequirementListGrouping()
  const folding = createGroupFolding<RequirementsTabGroupName>(["Done"])
  const projectHasRequirements = () =>
    overview().rows.some((row) => row.project.id === props.project)
  return (
    <>
      <div class="flex items-center justify-end gap-3">
        <GroupByStateSwitch grouping={grouping} />
        {props.newRequirementButton}
      </div>
      <Loading fallback={<GroupedListLoading label="Loading requirements" groupCount={3} />}>
        <Show
          when={projectHasRequirements()}
          fallback={
            <EmptyState drawing={<MessageToRequirementDrawing />} title="No requirement yet" />
          }
        >
          <Show
            when={grouping.requirementListGrouping() === "GroupedByState"}
            fallback={
              <RequirementTable rows={requirementsInOneList(overview().rows, props.project)} />
            }
          >
            <div class="flex flex-col gap-4">
              <For
                each={groupRequirementsOfProject(overview().rows, props.project)}
                keyed={(group) => group.name}
              >
                {(group) => (
                  <RequirementsTabGroupSection
                    group={group()}
                    folded={folding.isFolded(group().name)}
                    toggleFolding={() => folding.toggleFolding(group().name)}
                  />
                )}
              </For>
            </div>
          </Show>
        </Show>
      </Loading>
    </>
  )
}
