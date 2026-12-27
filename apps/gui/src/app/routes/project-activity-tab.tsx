import type { ProjectId } from "@agent-os/domain"
import { useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { ProjectActivityOverview } from "@/features/activity/components/project-activity-overview.tsx"

/** A project's Activity tab: everything that happened in it, newest first. Made anew for each project. */
export function ProjectActivityTab() {
  const params = useParams<{ project: string }>()
  return (
    <div class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-8 pb-12">
      <Show when={params.project as ProjectId} keyed>
        {(project) => <ProjectActivityOverview project={project} />}
      </Show>
    </div>
  )
}
