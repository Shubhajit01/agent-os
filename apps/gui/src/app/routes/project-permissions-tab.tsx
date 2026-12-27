import type { ProjectId } from "@agent-os/domain"
import { useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { ProjectPermissionsOverview } from "@/features/permissions/components/project-permissions-overview.tsx"
import { WaitingToolCallsSection } from "@/features/permissions/components/waiting-tool-calls-section.tsx"

/** A project's Permissions tab: the tool calls that wait, then the project's level and rules. */
export function ProjectPermissionsTab() {
  const params = useParams<{ project: string }>()
  return (
    <div class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-8 pb-10">
      <Show when={params.project as ProjectId} keyed>
        {(project) => (
          <>
            <WaitingToolCallsSection project={project} />
            <ProjectPermissionsOverview project={project} />
          </>
        )}
      </Show>
    </div>
  )
}
