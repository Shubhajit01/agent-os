import type { ProjectId } from "@agent-os/domain"
import { useNavigate, useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { ProjectRequirementsOverview } from "@/features/requirements/components/project-requirements-overview.tsx"
import { HOME_PATH } from "@/lib/screen-paths.ts"
import { Button } from "@/ui/button.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import type { HomeOpening } from "./home-page.tsx"

/** A project's Requirements tab: its requirements in one list, or in groups for each status. Made anew for each project. */
export function ProjectRequirementsTab() {
  const params = useParams<{ project: string }>()
  const navigate = useNavigate()
  const project = () => params.project as ProjectId
  const openNewRequirementBox = () =>
    navigate(HOME_PATH, {
      state: {
        focusNewRequirementBox: true,
        projectPickedAtStart: project(),
      } satisfies HomeOpening,
    })
  return (
    <div class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-8 pb-12">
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
