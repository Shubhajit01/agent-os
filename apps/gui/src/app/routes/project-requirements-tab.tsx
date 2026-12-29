import type { ProjectId } from "@agent-os/domain"
import { useNavigate, useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { NewRequirementComposerBox } from "@/features/requirements/components/new-requirement-composer-box.tsx"
import { ProjectRequirementsOverview } from "@/features/requirements/components/project-requirements-overview.tsx"
import { createNewRequirementDialog } from "@/features/requirements/stores/new-requirement-dialog.ts"
import { projectRequirementPanelPath } from "@/lib/screen-paths.ts"
import { Button } from "@/ui/button.tsx"
import { Dialog, DialogHeader } from "@/ui/dialog.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/** A project's Requirements tab: its requirements in one list, or in groups for each status. Made anew for each project. */
export function ProjectRequirementsTab() {
  const params = useParams<{ project: string }>()
  const navigate = useNavigate()
  const project = () => params.project as ProjectId
  const newRequirement = createNewRequirementDialog()
  return (
    <div class="flex w-full grow flex-col gap-8 px-8 pt-8 pb-12">
      <Show when={project()} keyed>
        {(shownProject) => (
          <ProjectRequirementsOverview
            project={shownProject}
            newRequirementButton={
              <Button variant="primary" onClick={newRequirement.open}>
                <SolarIcon name="plus" size={16} />
                New requirement
              </Button>
            }
          />
        )}
      </Show>
      <Dialog open={newRequirement.isOpen()} onClose={newRequirement.close} initialFocus="textarea">
        <DialogHeader title="New requirement" />
        <NewRequirementComposerBox
          project={project()}
          openNewRequirement={(requirement) => {
            newRequirement.close()
            navigate(projectRequirementPanelPath(project(), requirement))
          }}
        />
      </Dialog>
    </div>
  )
}
