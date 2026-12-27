import type { ProjectSummary } from "@agent-os/protocol"
import { useLocation } from "@solidjs/router"
import { For, Loading, Show } from "solid-js"
import { FirstProjectStepButton } from "@/components/first-project-step-button.tsx"
import { ProjectIcon } from "@/components/icons/project-icon.tsx"
import { SetupProblemNotice } from "@/components/setup-problem-notice.tsx"
import { useAddProjectDialogOpening } from "@/lib/add-project-dialog-opening.ts"
import { projectPath, projectTabPath } from "@/lib/screen-paths.ts"
import { IconButton } from "@/ui/button.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createProjectList } from "../api/project-list.ts"

/** A project's row: it opens the project's page, and stays marked on every tab of it. */
function SidebarProjectRow(props: { project: typeof ProjectSummary.Type }) {
  const location = useLocation()
  const isOpen = () => {
    const page = projectPath(props.project.id)
    return location.pathname === page || location.pathname.startsWith(`${page}/`)
  }
  return (
    <li>
      <a
        href={projectTabPath(props.project.id, "requirements")}
        data-open={isOpen() ? "" : undefined}
        class="flex min-h-9 items-center gap-3 rounded-lg px-3 text-zinc-700 hover:bg-zinc-100 data-open:bg-zinc-100 data-open:font-medium data-open:text-zinc-900"
      >
        <ProjectIcon appearance={props.project.appearance} />
        <span class="min-w-0 truncate" title={props.project.name}>
          {props.project.name}
        </span>
      </a>
    </li>
  )
}

/** In the place of the project list while there is none: what shows here, and the next step to it. */
function NoProjectYet() {
  return (
    <div class="mx-1">
      <EmptyState
        size="compact"
        title="Your projects show here"
        action={<FirstProjectStepButton variant="outline" />}
      />
    </div>
  )
}

function ProjectListLoading() {
  return (
    <LoadingPlaceholder label="Loading projects" class="flex flex-col gap-0.5">
      <Skeleton class="mx-3 my-2.5 h-4" />
      <Skeleton class="mx-3 my-2.5 h-4 w-2/3" />
    </LoadingPlaceholder>
  )
}

/**
 * The "Projects" part of the sidebar: each project as its line icon in its color, which opens
 * the project's page, and "Add a project". With no project there is no heading, only the next step.
 */
export function SidebarProjectList() {
  const projects = createProjectList()
  const addProjectDialog = useAddProjectDialogOpening()
  return (
    <section aria-label="Projects" class="mt-5">
      <Loading fallback={<ProjectListLoading />}>
        <Show when={projects().length > 0} fallback={<NoProjectYet />}>
          <div class="mx-3 mb-1 flex min-h-7 items-center">
            <h2 class="grow text-xs text-zinc-500">Projects</h2>
            <IconButton label="Add a project" size="small" onClick={() => addProjectDialog.show()}>
              <SolarIcon name="plus" size={16} />
            </IconButton>
          </div>
          <ul class="flex flex-col gap-0.5">
            <For each={projects()} keyed={(project) => project.id}>
              {(project) => <SidebarProjectRow project={project()} />}
            </For>
          </ul>
          <SetupProblemNotice />
        </Show>
      </Loading>
    </section>
  )
}
