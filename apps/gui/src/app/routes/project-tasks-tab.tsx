import type { ProjectId } from "@agent-os/domain"
import { useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { MergedCodeNotices } from "@/features/projects/components/merged-code-notices.tsx"
import { ProjectTasksOverview } from "@/features/tasks/components/project-tasks-overview.tsx"

/**
 * A project's Tasks tab: every task of its locked requirements, and what happens with it now. Made
 * anew for each project, so nothing of another project stays.
 */
export function ProjectTasksTab() {
  const params = useParams<{ project: string }>()
  return (
    <div class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-8 pb-12">
      <Show when={params.project as ProjectId} keyed>
        {(project) => (
          <>
            <MergedCodeNotices project={project} />
            <ProjectTasksOverview project={project} />
          </>
        )}
      </Show>
    </div>
  )
}
