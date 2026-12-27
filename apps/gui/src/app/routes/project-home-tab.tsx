import type { ProjectId, RequirementId } from "@agent-os/domain"
import { useLocation, useNavigate, useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { WaitingToolCallsSection } from "@/features/permissions/components/waiting-tool-calls-section.tsx"
import { createProjectList } from "@/features/projects/api/project-list.ts"
import { HomeOverview } from "@/features/requirements/components/home-overview.tsx"
import { NewRequirementComposerBox } from "@/features/requirements/components/new-requirement-composer-box.tsx"
import { projectHomeRequirementPanelPath } from "@/lib/screen-paths.ts"
import { ComposerContextItem } from "@/ui/composer.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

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

/** Where a new requirement goes: the project's folder, and the branch its work merges into. */
function ProjectFolderAndBranch(props: { project: ProjectId }) {
  const projects = createProjectList()
  const shownProject = () => projects().find((project) => project.id === props.project)
  return (
    <Show when={shownProject()}>
      {(project) => (
        <>
          <ComposerContextItem icon={<SolarIcon name="folder" size={16} />}>
            {project().name}
          </ComposerContextItem>
          <Show when={project().forge?.branch}>
            {(branch) => (
              <ComposerContextItem icon={<SolarIcon name="git-branch" size={16} />}>
                {branch()}
              </ComposerContextItem>
            )}
          </Show>
        </>
      )}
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
      <div class="sticky bottom-0 mt-auto bg-white pt-2 pb-6">
        <NewRequirementComposerBox
          project={props.project}
          context={<ProjectFolderAndBranch project={props.project} />}
          openNewRequirement={openNewRequirement}
          focusAtStart={location.state?.focusNewRequirementBox === true}
          onFocusedAtStart={() => navigate(location.pathname, { replace: true, state: {} })}
        />
      </div>
    </div>
  )
}
