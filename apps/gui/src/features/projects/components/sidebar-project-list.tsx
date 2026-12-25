import type { ProjectSummary } from "@agent-os/protocol"
import { For, Loading, Show } from "solid-js"
import { SolarIcon } from "@/components/icons/icon-drawings.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { createProjectList } from "../api/project-list.ts"
import { createAddProjectDialogOpening } from "../stores/add-project-dialog-opening.ts"
import { AddProjectDialog } from "./add-project-dialog.tsx"

function SidebarProjectRow(props: { project: typeof ProjectSummary.Type }) {
  return (
    <li class="flex min-h-10 items-center gap-3 rounded-lg px-3 text-zinc-700">
      <ProjectIcon appearance={props.project.appearance} />
      <span>{props.project.name}</span>
    </li>
  )
}

/** The "Projects" part of the sidebar: each project as its line icon in its color, and "Add a project". */
export function SidebarProjectList() {
  const projects = createProjectList()
  const addProjectDialog = createAddProjectDialogOpening()
  return (
    <section aria-labelledby="sidebar-projects-heading">
      <div class="mx-3 mt-6 mb-1 flex items-center">
        <h2 id="sidebar-projects-heading" class="grow text-xs text-zinc-500">
          Projects
        </h2>
        <button
          type="button"
          aria-label="Add a project"
          title="Add a project"
          class="flex size-6 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100"
          onClick={() => addProjectDialog.show()}
        >
          <SolarIcon name="add" size={16} />
        </button>
      </div>
      <Loading fallback={<p class="px-3 text-zinc-500">Loading projects</p>}>
        <ul class="flex flex-col gap-1">
          <For each={projects()} keyed={(project) => project.id}>
            {(project) => <SidebarProjectRow project={project()} />}
          </For>
        </ul>
      </Loading>
      <Show when={addProjectDialog.isOpen()}>
        <AddProjectDialog
          onClose={() => addProjectDialog.hide()}
          onAdded={() => addProjectDialog.hide()}
        />
      </Show>
    </section>
  )
}
