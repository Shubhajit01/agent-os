import { type ProjectId, requirementDisplayName, requirementNumberText } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Loading, Show } from "solid-js"
import { MessageToRequirementDrawing } from "@/components/empty-state-drawings.tsx"
import { GroupByStatusSwitch } from "@/components/group-by-status-switch.tsx"
import { TokensUsed } from "@/components/tokens-used.tsx"
import { createGroupFolding } from "@/lib/group-folding.ts"
import { projectRequirementPanelPath } from "@/lib/screen-paths.ts"
import { matchesSearch } from "@/lib/search-text.ts"
import { CollapsibleGroup } from "@/ui/collapsible-group.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { Input } from "@/ui/input.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { StatusDot, type StatusDotTone } from "@/ui/status-dot.tsx"
import type { StatusPillTone } from "@/ui/status-pill.tsx"
import { VirtualRows } from "@/ui/virtual-rows.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"
import { createRequirementOverview } from "../api/requirement-overview.ts"
import { createRequirementListGrouping } from "../stores/requirement-list-grouping.ts"
import { createRequirementSearch } from "../stores/requirement-search.ts"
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

const ROW_COLUMNS = "grid-cols-[16px_64px_minmax(0,1fr)_140px_100px]"

function RequirementTableRow(props: { row: RequirementRow; dotTone: StatusDotTone }) {
  return (
    <ListRow
      href={projectRequirementPanelPath(props.row.project.id, props.row.requirement.id)}
      class={ROW_COLUMNS}
      actions={<RequirementRowActions row={props.row} />}
    >
      <StatusDot tone={props.dotTone} />
      <span class="text-xs whitespace-nowrap text-zinc-500">
        {requirementNumberText(props.row.requirement)}
      </span>
      <span class="flex min-w-0 flex-col">
        <span class="truncate text-sm font-medium">
          {requirementDisplayName(props.row.requirement)}
        </span>
        <span class="truncate text-xs text-zinc-500">{requirementNote(props.row)}</span>
      </span>
      <span class="text-sm whitespace-nowrap text-zinc-600">{requirementProgress(props.row)}</span>
      <span class="truncate text-right text-sm text-zinc-600 tabular-nums">
        <TokensUsed on={{ requirement: props.row.requirement.id }} />
      </span>
    </ListRow>
  )
}

function RequirementTable(props: { rows: ReadonlyArray<RequirementRow> }) {
  return (
    <div class="flex flex-col">
      <div class={`grid ${ROW_COLUMNS} gap-4 py-2 pr-13 pl-3 text-xs text-zinc-400`}>
        <span />
        <span>Number</span>
        <span>Name</span>
        <span>Tasks</span>
        <span class="text-right">Used</span>
      </div>
      <VirtualRows rows={props.rows} keyOf={(row) => row.requirement.id}>
        {(row) => (
          <RequirementTableRow
            row={row()}
            dotTone={GROUP_DOT_TONE[tabGroupOfRequirement(row()) ?? "Building"]}
          />
        )}
      </VirtualRows>
    </div>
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

const requirementMatchesSearch = (row: RequirementRow, search: string) =>
  matchesSearch(search, [
    requirementNumberText(row.requirement),
    requirementDisplayName(row.requirement),
    requirementNote(row),
  ])

/**
 * A project's Requirements tab: its requirements in one list, or in groups for each status, and
 * `newRequirementButton`, the tab's one main action.
 */
export function ProjectRequirementsOverview(props: {
  project: ProjectId
  newRequirementButton: JSX.Element
}) {
  const overview = createRequirementOverview(props.project)
  const grouping = createRequirementListGrouping()
  const folding = createGroupFolding<RequirementsTabGroupName>(["Done"])
  const search = createRequirementSearch(() => props.project)
  const projectHasRequirements = () =>
    overview().rows.some((row) => row.project.id === props.project)
  const foundRows = () =>
    overview().rows.filter((row) => requirementMatchesSearch(row, search.searchText()))
  return (
    <>
      <div class="flex items-center gap-3">
        <Loading>
          <Show when={projectHasRequirements()}>
            <Input
              variant="search"
              type="search"
              aria-label="Search requirements"
              placeholder="Search requirements"
              value={search.searchText()}
              onValueChange={search.searchFor}
            />
          </Show>
        </Loading>
        <span class="grow" />
        <Loading>
          <Show when={projectHasRequirements()}>
            <GroupByStatusSwitch grouping={grouping} />
          </Show>
        </Loading>
        {props.newRequirementButton}
      </div>
      <Loading fallback={<WaitingForContent label="Loading requirements" />}>
        <Show
          when={projectHasRequirements()}
          fallback={
            <EmptyState drawing={<MessageToRequirementDrawing />} title="No requirement yet" />
          }
        >
          <Show
            when={requirementsInOneList(foundRows(), props.project).length > 0}
            fallback={<p class="text-sm text-zinc-500">No requirement matches.</p>}
          >
            <Show
              when={grouping.listGrouping() === "GroupedByStatus"}
              fallback={
                <RequirementTable rows={requirementsInOneList(foundRows(), props.project)} />
              }
            >
              <div class="flex flex-col gap-4">
                <For
                  each={groupRequirementsOfProject(foundRows(), props.project)}
                  keyed={(group) => group.name}
                >
                  {(group) => (
                    <RequirementsTabGroupSection
                      group={group()}
                      folded={!search.isSearching() && folding.isFolded(group().name)}
                      toggleFolding={() => {
                        // While the user searches, every group is open: a press changes nothing.
                        if (!search.isSearching()) folding.toggleFolding(group().name)
                      }}
                    />
                  )}
                </For>
              </div>
            </Show>
          </Show>
        </Show>
      </Loading>
    </>
  )
}
