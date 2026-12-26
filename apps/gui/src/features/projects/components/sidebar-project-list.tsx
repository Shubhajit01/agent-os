import type { ProjectSummary } from "@agent-os/protocol"
import { For, Loading, Show } from "solid-js"
import { AddProjectButton } from "@/components/add-project-button.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { useAddProjectDialogOpening } from "@/lib/add-project-dialog-opening.ts"
import { IconButton } from "@/ui/button.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createProjectList } from "../api/project-list.ts"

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
function NoProjectYet() {
  return (
    <div class="mx-1 mt-1">
      <EmptyState
        size="compact"
        title="No project yet"
        action={<AddProjectButton variant="outline" />}
      />
    </div>
  )
}

/** The "Projects" part of the sidebar: each project as its line icon in its color, and "Add a project". */
export function SidebarProjectList() {
  const projects = createProjectList()
  const addProjectDialog = useAddProjectDialogOpening()
  return (
    <section aria-labelledby="sidebar-projects-heading">
      <div class="mx-3 mt-5 mb-1 flex min-h-7 items-center">
        <h2 id="sidebar-projects-heading" class="grow text-xs text-zinc-500">
          Projects
        </h2>
        <Loading>
          <Show when={projects().length > 0}>
            <IconButton label="Add a project" size="small" onClick={() => addProjectDialog.show()}>
              <SolarIcon name="plus" size={16} />
            </IconButton>
          </Show>
        </Loading>
      </div>
      <Loading
        fallback={
          <LoadingPlaceholder label="Loading projects" class="flex flex-col gap-0.5">
            <Skeleton class="mx-3 my-2.5 h-4" />
            <Skeleton class="mx-3 my-2.5 h-4 w-2/3" />
          </LoadingPlaceholder>
        }
      >
        <Show when={projects().length > 0} fallback={<NoProjectYet />}>
          <ul class="flex flex-col gap-0.5">
            <For each={projects()} keyed={(project) => project.id}>
              {(project) => <SidebarProjectRow project={project()} />}
            </For>
          </ul>
        </Show>
      </Loading>
    </section>
  )
}
