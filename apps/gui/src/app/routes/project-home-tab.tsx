import type { ProjectId, RequirementId } from "@agent-os/domain"
import { useLocation, useNavigate, useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { WaitingToolCallsSection } from "@/features/permissions/components/waiting-tool-calls-section.tsx"
import { HomeOverview } from "@/features/requirements/components/home-overview.tsx"
import { NewRequirementComposerBox } from "@/features/requirements/components/new-requirement-composer-box.tsx"
import { projectHomeRequirementPanelPath } from "@/lib/screen-paths.ts"

/** The history state that opens a new requirement's panel with the first chat message. */
export interface NewRequirementOpening {
  readonly firstMessage: string
}

/** The history state that opens a project's Home with the cursor in the box for a new requirement. */
export interface ProjectHomeOpening {
  readonly focusNewRequirementBox: boolean
}

/**
 * A project's Home: what needs the user, how each requirement goes, and the box for a new
 * requirement. Made anew for each project.
 */
export function ProjectHomeTab() {
  const params = useParams<{ project: string }>()
  return (
    <Show when={params.project as ProjectId} keyed>
      {(project) => <ProjectHome project={project} />}
    </Show>
  )
}

function ProjectHome(props: { project: ProjectId }) {
  const navigate = useNavigate()
  const location = useLocation<ProjectHomeOpening>()
  const openNewRequirement = (requirement: RequirementId, firstMessage: string) =>
    navigate(projectHomeRequirementPanelPath(props.project, requirement), {
      state: { firstMessage } satisfies NewRequirementOpening,
    })
  return (
    <div class="flex w-full max-w-215 grow flex-col gap-14 px-8 pt-10">
      <HomeOverview
        project={props.project}
        toolCallsThatWait={<WaitingToolCallsSection project={props.project} />}
      />
      <NewRequirementComposerBox
        project={props.project}
        openNewRequirement={openNewRequirement}
        focusAtStart={location.state?.focusNewRequirementBox === true}
        onFocusedAtStart={() => navigate(location.pathname, { replace: true, state: {} })}
      />
    </div>
  )
}
