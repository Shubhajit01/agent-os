import type { ProjectSummary } from "@agent-os/protocol"
import { For, Loading, Show } from "solid-js"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { Button, IconButton } from "@/ui/button.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createProjectList } from "../api/project-list.ts"
import { createAddProjectDialogOpening } from "../stores/add-project-dialog-opening.ts"
import { AddProjectDialog } from "./add-project-dialog.tsx"

function SidebarProjectRow(props: { project: typeof ProjectSummary.Type }) {
  return (
    <li class="flex min-h-9 items-center gap-3 rounded-lg px-3 text-zinc-700">
      <ProjectIcon appearance={props.project.appearance} />
      <span class="min-w-0 truncate" title={props.project.name}>
        {props.project.name}
      </span>
    </li>
  )
}

/** In the place of the project list while there is none: what a project is, and the way to add one. */
function NoProjectYet(props: { onAddProject: () => void }) {
  return (
    <div class="mx-1 mt-1 flex flex-col gap-3 rounded-xl border border-line bg-zinc-50 p-3">
      <div class="flex flex-col gap-1">
        <p class="text-sm font-medium text-zinc-900">No project yet</p>
        <p class="text-xs leading-5 text-zinc-600">
          A project is a git repo that agents work on. Add one to start.
        </p>
      </div>
      <Button variant="primary" onClick={() => props.onAddProject()}>
        <SolarIcon name="add" size={16} />
        New project
      </Button>
    </div>
  )
}

/** The "Projects" part of the sidebar: each project as its line icon in its color, and "Add a project". */
export function SidebarProjectList() {
  const projects = createProjectList()
  const addProjectDialog = createAddProjectDialogOpening()
  return (
    <section aria-labelledby="sidebar-projects-heading">
      <div class="mx-3 mt-5 mb-1 flex items-center">
        <h2 id="sidebar-projects-heading" class="grow text-xs text-zinc-500">
          Projects
        </h2>
        <IconButton label="Add a project" size="small" onClick={() => addProjectDialog.show()}>
          <SolarIcon name="add" size={16} />
        </IconButton>
      </div>
      <Loading
        fallback={
          <LoadingPlaceholder label="Loading projects" class="flex flex-col gap-0.5">
            <Skeleton class="mx-3 my-2.5 h-4" />
            <Skeleton class="mx-3 my-2.5 h-4 w-2/3" />
          </LoadingPlaceholder>
        }
      >
        <Show
          when={projects().length > 0}
          fallback={<NoProjectYet onAddProject={() => addProjectDialog.show()} />}
        >
          <ul class="flex flex-col gap-0.5">
            <For each={projects()} keyed={(project) => project.id}>
              {(project) => <SidebarProjectRow project={project()} />}
            </For>
          </ul>
        </Show>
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
