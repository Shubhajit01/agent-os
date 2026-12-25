import type { ProjectId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { For } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import type { ProjectChoiceTabs } from "@/lib/project-choice.ts"

/** Tabs over a list: "All projects", then one tab for each project. */
export function ProjectTabs(props: {
  projects: ReadonlyArray<typeof ProjectSummary.Type>
  tabs: ProjectChoiceTabs
}) {
  const tabClass = (selected: boolean) =>
    `-mb-px flex h-10 items-center gap-2 border-b-2 text-sm ${
      selected ? "border-zinc-900 font-medium text-zinc-900" : "border-transparent text-zinc-500"
    }`
  const isChosen = (projectId: ProjectId) => {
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
            aria-selected={isChosen(project().id) ? "true" : "false"}
            class={tabClass(isChosen(project().id))}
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
