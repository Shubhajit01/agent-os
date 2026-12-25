import type { ProjectId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { For, Loading, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { createRequirementOverview } from "../api/requirement-overview.ts"
import { createGroupFolding } from "../stores/group-folding.ts"
import { createProjectChoiceTabs, type ProjectChoiceTabs } from "../stores/project-choice.ts"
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

const GROUP_LABEL: Record<RequirementsPageGroupName, string> = {
  WaitingForYou: "WAITING FOR YOU",
  Building: "ON TRACK",
  Draft: "DRAFT",
  Locked: "LOCKED",
  Done: "DONE",
}

const GROUP_PILL_CLASS: Record<RequirementsPageGroupName, string> = {
  WaitingForYou: "bg-orange-50 text-orange-700",
  Building: "bg-green-50 text-green-700",
  Draft: "bg-zinc-100 text-zinc-600",
  Locked: "bg-violet-50 text-violet-700",
  Done: "bg-blue-50 text-blue-700",
}

const GROUP_DOT_CLASS: Record<RequirementsPageGroupName, string> = {
  WaitingForYou: "bg-amber-500",
  Building: "bg-green-500",
  Draft: "bg-zinc-300",
  Locked: "bg-violet-500",
  Done: "bg-blue-500",
}

const ROW_COLUMNS = "grid-cols-[16px_minmax(0,1fr)_140px_140px]"

function ProjectTabs(props: {
  projects: ReadonlyArray<typeof ProjectSummary.Type>
  tabs: ProjectChoiceTabs
}) {
  const tabClass = (selected: boolean) =>
    `-mb-px flex h-10 items-center gap-2 border-b-2 text-sm ${
      selected ? "border-zinc-900 font-medium text-zinc-900" : "border-transparent text-zinc-500"
    }`
  const isShown = (projectId: ProjectId) => {
    const choice = props.tabs.projectChoice()
    return choice._tag === "OneProject" && choice.project === projectId
  }
  return (
    <div
      role="tablist"
      aria-label="Project"
      class="flex flex-wrap items-end gap-6 border-b border-line"
    >
      <button
        type="button"
        role="tab"
        aria-selected={props.tabs.projectChoice()._tag === "AllProjects" ? "true" : "false"}
        class={tabClass(props.tabs.projectChoice()._tag === "AllProjects")}
        onClick={() => props.tabs.showAllProjects()}
      >
        All projects
      </button>
      <For each={props.projects} keyed={(project) => project.id}>
        {(project) => (
          <button
            type="button"
            role="tab"
            aria-selected={isShown(project().id) ? "true" : "false"}
            class={tabClass(isShown(project().id))}
            onClick={() => props.tabs.showOneProject(project().id)}
          >
            <ProjectIcon appearance={project().appearance} />
            {project().name}
          </button>
        )}
      </For>
    </div>
  )
}

function RequirementTableRow(props: { row: RequirementRow; dotClass: string }) {
  return (
    <a
      href={`/requirements/${props.row.project.id}/${props.row.requirement.id}`}
      class={`grid min-h-14 ${ROW_COLUMNS} items-center gap-4 border-t border-zinc-100 px-3 hover:bg-zinc-50`}
    >
      <span aria-hidden="true" class={`size-2 rounded-full ${props.dotClass}`} />
      <span class="flex min-w-0 flex-col">
        <span class="truncate text-sm font-medium">{props.row.requirement.text}</span>
        <span class="truncate text-xs text-zinc-500">{requirementNote(props.row)}</span>
      </span>
      <span class="flex items-center gap-2 text-sm text-zinc-700">
        <ProjectIcon appearance={props.row.project.appearance} />
        {props.row.project.name}
      </span>
      <span class="text-sm whitespace-nowrap text-zinc-600">{requirementProgress(props.row)}</span>
    </a>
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
    <section class="flex flex-col" aria-label={GROUP_LABEL[props.group.name]}>
      <button
        type="button"
        class="flex items-center gap-2 py-2 text-left"
        aria-expanded={props.folded ? "false" : "true"}
        onClick={() => props.toggleFolding()}
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          class={`text-zinc-500 ${props.folded ? "-rotate-90" : ""}`}
        >
          <path d="M19 9L12 15L5 9" />
        </svg>
        <span
          class={`rounded-lg px-2 py-1 text-xs font-semibold tracking-wide ${GROUP_PILL_CLASS[props.group.name]}`}
        >
          {GROUP_LABEL[props.group.name]}
        </span>
        <span class="text-xs text-zinc-500">· {count()}</span>
      </button>
      <Show when={!props.folded && props.group.rows.length > 0}>
        <div class={`grid ${ROW_COLUMNS} gap-4 px-3 py-2 text-xs text-zinc-400`}>
          <span />
          <span>Name</span>
          <span>Project</span>
          <span>Tasks</span>
        </div>
        <For each={props.group.rows} keyed={(row) => row.requirement.id}>
          {(row) => (
            <RequirementTableRow row={row()} dotClass={GROUP_DOT_CLASS[props.group.name]} />
          )}
        </For>
      </Show>
    </section>
  )
}

/** Every requirement, grouped by what happens next, with tabs to show one project. */
export function RequirementsPageOverview() {
  const overview = createRequirementOverview()
  const tabs = createProjectChoiceTabs()
  const folding = createGroupFolding<RequirementsPageGroupName>(["Done"])
  const projectsWithRequirements = () => {
    const seen = new Map<string, typeof ProjectSummary.Type>()
    for (const row of overview().rows) seen.set(row.project.id, row.project)
    return [...seen.values()]
  }
  return (
    <Loading fallback={<p class="text-zinc-500">Loading</p>}>
      <ProjectTabs projects={projectsWithRequirements()} tabs={tabs} />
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
    </Loading>
  )
}
