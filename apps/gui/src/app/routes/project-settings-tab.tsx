import type { ProjectId } from "@agent-os/domain"
import { useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { ProjectSettingsOverview } from "@/features/settings/components/project-settings-overview.tsx"

/** A project's Settings tab: what belongs to this project alone. */
export function ProjectSettingsTab() {
  const params = useParams<{ project: string }>()
  return (
    <div class="mx-auto flex w-full max-w-220 grow flex-col gap-8 px-8 pt-8 pb-10">
      <Show when={params.project as ProjectId} keyed>
        {(project) => <ProjectSettingsOverview project={project} />}
      </Show>
    </div>
  )
}
