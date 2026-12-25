import { For, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { createRequirementGroupFolding } from "../stores/requirement-group-folding.ts"
import {
  type RequirementGroup,
  type RequirementGroupName,
  type RequirementRow,
  requirementNote,
  requirementProgress,
} from "../utils/requirement-groups.ts"

const GROUP_LABEL: Record<RequirementGroupName, string> = {
  WaitingForYou: "WAITING FOR YOU",
  OnTrack: "ON TRACK",
  Done: "DONE",
}

const GROUP_PILL_CLASS: Record<RequirementGroupName, string> = {
  WaitingForYou: "bg-orange-50 text-orange-700",
  OnTrack: "bg-green-50 text-green-700",
  Done: "bg-zinc-100 text-zinc-600",
}

/** The address of a requirement's panel. */
export const requirementPanelPath = (row: RequirementRow) =>
  `/requirements/${row.project.id}/${row.requirement.id}`

function RequirementRowLink(props: { row: RequirementRow }) {
  return (
    <a
      href={requirementPanelPath(props.row)}
      class="grid min-h-15 grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-4 border-t border-zinc-100 px-3 hover:bg-zinc-50"
    >
      <ProjectIcon appearance={props.row.project.appearance} />
      <span class="flex min-w-0 flex-col gap-0.5">
        <span class="truncate text-sm">{props.row.requirement.text}</span>
        <span class="text-xs text-zinc-500">
          {props.row.project.name} · {requirementNote(props.row)}
        </span>
      </span>
      <span class="text-xs whitespace-nowrap text-zinc-500">{requirementProgress(props.row)}</span>
    </a>
  )
}

/** Home's requirements, grouped by what they wait for. A group folds on a click on its name. */
export function RequirementGroupList(props: { groups: ReadonlyArray<RequirementGroup> }) {
  const folding = createRequirementGroupFolding()
  return (
    <section aria-labelledby="home-requirements-heading" class="flex flex-col gap-2">
      <h2 id="home-requirements-heading" class="mb-1 text-xl font-semibold tracking-tight">
        Requirements
      </h2>
      <For each={props.groups} keyed={(group) => group.name}>
        {(group) => (
          <div class="flex flex-col">
            <button
              type="button"
              class="flex items-center gap-2 px-1 pt-3 pb-2 text-left"
              aria-expanded={folding.isFolded(group().name) ? "false" : "true"}
              onClick={() => folding.toggleFolding(group().name)}
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                class={`text-zinc-500 ${folding.isFolded(group().name) ? "-rotate-90" : ""}`}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
              <span
                class={`rounded-lg px-2 py-1 text-xs font-semibold tracking-wide ${GROUP_PILL_CLASS[group().name]}`}
              >
                {GROUP_LABEL[group().name]}
              </span>
              <span class="text-xs text-zinc-500">{group().rows.length}</span>
            </button>
            <Show when={!folding.isFolded(group().name)}>
              <For each={group().rows} keyed={(row) => row.requirement.id}>
                {(row) => <RequirementRowLink row={row()} />}
              </For>
            </Show>
          </div>
        )}
      </For>
    </section>
  )
}
