import type { ProjectId } from "@agent-os/domain"
import { useParams } from "@solidjs/router"
import { MergedCodeNotices } from "@/features/projects/components/merged-code-notices.tsx"
import { ProjectTasksOverview } from "@/features/tasks/components/project-tasks-overview.tsx"

/** A project's Tasks tab: every task of its locked requirements, and what happens with it now. */
export function ProjectTasksTab() {
  const params = useParams<{ project: string }>()
  const project = () => params.project as ProjectId
  return (
    <div class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-8 pb-12">
      <MergedCodeNotices project={project()} />
      <ProjectTasksOverview project={project()} />
    </div>
  )
}
