import type { ProjectId } from "@agent-os/domain"
import { useNavigate } from "@solidjs/router"
import { Loading, onSettled, Show } from "solid-js"
import { NoProjectYetState } from "@/components/no-project-yet-state.tsx"
import { createProjectList } from "@/lib/project-list.ts"
import { projectTabPath } from "@/lib/screen-paths.ts"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"

/** Opens the Home of `project` in the place of this page, so that Back does not come here again. */
function OpenProjectHome(props: { project: ProjectId }) {
  const navigate = useNavigate()
  onSettled(() => navigate(projectTabPath(props.project, "home"), { replace: true }))
  return null
}

/**
 * Where the app opens: the first project's Home. With no project yet, only the first step to one, in
 * the middle of the page.
 */
export function StartPage() {
  const projects = createProjectList()
  return (
    <main class="flex grow flex-col items-center justify-center px-8 pb-20">
      <Loading fallback={<WaitingForContent label="Loading projects" />}>
        <Show when={projects()[0]} fallback={<NoProjectYetState />}>
          {(firstProject) => <OpenProjectHome project={firstProject().id} />}
        </Show>
      </Loading>
    </main>
  )
}
