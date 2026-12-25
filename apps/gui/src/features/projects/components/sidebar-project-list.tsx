import type { ProjectSummary } from "@agent-os/protocol"
import { For, Loading } from "solid-js"
import { ProjectIconDrawing } from "@/components/icons/icon-drawings.tsx"
import { createProjectList } from "../api/project-list.ts"
import { projectColorClass } from "../utils/project-color-class.ts"

function SidebarProjectRow(props: { project: typeof ProjectSummary.Type }) {
  return (
    <li class="flex min-h-10 items-center gap-3 rounded-lg px-3 text-zinc-700">
      <span class={projectColorClass[props.project.appearance?.color ?? "orange"]}>
        <ProjectIconDrawing icon={props.project.appearance?.icon ?? "programming"} />
      </span>
      <span>{props.project.name}</span>
    </li>
  )
}

/** The "Projects" part of the sidebar: each project as its line icon in its color. */
export function SidebarProjectList() {
  const projects = createProjectList()
  return (
    <section aria-labelledby="sidebar-projects-heading">
      <h2 id="sidebar-projects-heading" class="mx-3 mt-6 mb-1 text-xs text-zinc-500">
        Projects
      </h2>
      <Loading fallback={<p class="px-3 text-zinc-500">Loading projects</p>}>
        <ul class="flex flex-col gap-1">
          <For each={projects()} keyed={(project) => project.id}>
            {(project) => <SidebarProjectRow project={project()} />}
          </For>
        </ul>
      </Loading>
    </section>
  )
}
