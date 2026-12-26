import { requirementDisplayName } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import type { JSX } from "@solidjs/web"
import { For, Loading, Match, Show, Switch } from "solid-js"
import { MessageToRequirementDrawing } from "@/components/empty-state-drawings.tsx"
import { GroupedListLoading } from "@/components/grouped-list-loading.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { NoProjectYetState } from "@/components/no-project-yet-state.tsx"
import { ProjectTabs } from "@/components/project-tabs.tsx"
import { SpentAmount } from "@/components/spent-amount.tsx"
import { createGroupFolding } from "@/lib/group-folding.ts"
import { createProjectChoiceTabs } from "@/lib/project-choice.ts"
import { requirementPanelPath } from "@/lib/screen-paths.ts"
import { CollapsibleGroup } from "@/ui/collapsible-group.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { PageHeader } from "@/ui/page-header.tsx"
import { StatusDot, type StatusDotTone } from "@/ui/status-dot.tsx"
import type { StatusPillTone } from "@/ui/status-pill.tsx"
import { createRequirementOverview } from "../api/requirement-overview.ts"
import {
  type RequirementRow,
  requirementNote,
  requirementProgress,
} from "../utils/requirement-groups.ts"
import {
  groupRequirementsForPage,
  type RequirementsPageGroup,
  type RequirementsPageGroupName,
} from "../utils/requirements-page-groups.ts"
import { RequirementRowActions } from "./requirement-row-actions.tsx"

const GROUP_LABEL: Record<RequirementsPageGroupName, string> = {
  WaitingForYou: "Waiting for you",
  Building: "On track",
  Draft: "Draft",
  BeingPlanned: "Planning",
  Done: "Done",
}

const GROUP_PILL_TONE: Record<RequirementsPageGroupName, StatusPillTone> = {
  WaitingForYou: "orange",
  Building: "green",
  Draft: "gray",
  BeingPlanned: "violet",
  Done: "blue",
}

const GROUP_DOT_TONE: Record<RequirementsPageGroupName, StatusDotTone> = {
  WaitingForYou: "amber",
  Building: "green",
  Draft: "gray",
  BeingPlanned: "violet",
  Done: "blue",
}

const ROW_COLUMNS = "grid-cols-[16px_minmax(0,1fr)_140px_140px_100px]"

function RequirementTableRow(props: { row: RequirementRow; dotTone: StatusDotTone }) {
  return (
    <ListRow
      href={requirementPanelPath(props.row.project.id, props.row.requirement.id)}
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
      <span class="flex items-center gap-2 text-sm text-zinc-700">
        <ProjectIcon appearance={props.row.project.appearance} />
        {props.row.project.name}
      </span>
      <span class="text-sm whitespace-nowrap text-zinc-600">{requirementProgress(props.row)}</span>
      <span class="truncate text-right text-sm text-zinc-600 tabular-nums">
        <SpentAmount on={{ requirement: props.row.requirement.id }} />
      </span>
    </ListRow>
  )
}

function RequirementsPageGroupSection(props: {
  group: RequirementsPageGroup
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
        <div class={`grid ${ROW_COLUMNS} gap-4 py-2 pr-13 pl-3 text-xs text-zinc-400`}>
          <span />
          <span>Name</span>
          <span>Project</span>
          <span>Tasks</span>
          <span class="text-right">Spent</span>
        </div>
        <For each={props.group.rows} keyed={(row) => row.requirement.id}>
          {(row) => <RequirementTableRow row={row()} dotTone={GROUP_DOT_TONE[props.group.name]} />}
        </For>
      </Show>
    </CollapsibleGroup>
  )
}

/**
 * The Requirements page: its header, then every requirement, grouped by what happens next, with
 * tabs to show one project. `newRequirementButton` shows only when there is a project, so the
 * page never has two main actions.
 */
export function RequirementsPageOverview(props: { newRequirementButton: JSX.Element }) {
  const overview = createRequirementOverview()
  const tabs = createProjectChoiceTabs()
  const folding = createGroupFolding<RequirementsPageGroupName>(["Done"])
  const projectsWithRequirements = () => {
    const seen = new Map<string, typeof ProjectSummary.Type>()
    for (const row of overview().rows) seen.set(row.project.id, row.project)
    return [...seen.values()]
  }
  return (
    <>
      <PageHeader
        title="Requirements"
        actions={
          <Loading>
            <Show when={overview().readableProjectCount > 0}>{props.newRequirementButton}</Show>
          </Loading>
        }
      />
      <Loading fallback={<GroupedListLoading label="Loading requirements" groupCount={3} />}>
        <Switch>
          <Match when={overview().readableProjectCount === 0}>
            <NoProjectYetState />
          </Match>
          <Match when={overview().rows.length === 0}>
            <EmptyState drawing={<MessageToRequirementDrawing />} title="No requirement yet" />
          </Match>
          <Match when={overview().rows.length > 0}>
            <ProjectTabs projects={projectsWithRequirements()} tabs={tabs}>
              <div class="flex flex-col gap-4">
                <For
                  each={groupRequirementsForPage(overview().rows, tabs.projectChoice())}
                  keyed={(group) => group.name}
                >
                  {(group) => (
                    <RequirementsPageGroupSection
                      group={group()}
                      folded={folding.isFolded(group().name)}
                      toggleFolding={() => folding.toggleFolding(group().name)}
                    />
                  )}
                </For>
              </div>
            </ProjectTabs>
          </Match>
        </Switch>
      </Loading>
    </>
  )
}
