import type { ProjectId } from "@agent-os/domain"
import { useNavigate, useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { ProjectRequirementsOverview } from "@/features/requirements/components/project-requirements-overview.tsx"
import { projectTabPath } from "@/lib/screen-paths.ts"
import { Button } from "@/ui/button.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import type { ProjectHomeOpening } from "./project-home-tab.tsx"

/** A project's Requirements tab: its requirements in one list, or in groups for each status. Made anew for each project. */
export function ProjectRequirementsTab() {
  const params = useParams<{ project: string }>()
  const navigate = useNavigate()
  const project = () => params.project as ProjectId
  const openNewRequirementBox = () =>
    navigate(projectTabPath(project(), "home"), {
      state: { focusNewRequirementBox: true } satisfies ProjectHomeOpening,
    })
  return (
    <div class="flex w-full grow flex-col gap-8 px-8 pt-8 pb-12">
      <Show when={project()} keyed>
        {(shownProject) => (
          <ProjectRequirementsOverview
            project={shownProject}
            newRequirementButton={
              <Button variant="primary" onClick={openNewRequirementBox}>
                <SolarIcon name="plus" size={16} />
                New requirement
              </Button>
            }
          />
        )}
      </Show>
    </div>
  )
}
