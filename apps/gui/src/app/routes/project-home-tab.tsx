import type { ProjectId, RequirementId } from "@agent-os/domain"
import { useLocation, useNavigate, useParams } from "@solidjs/router"
import { Loading, Show } from "solid-js"
import { QuietAgentOsMark } from "@/components/agent-os-mark.tsx"
import { NeedsYouCards } from "@/components/needs-you-cards.tsx"
import { createToolCallsThatNeedYou } from "@/features/permissions/api/tool-calls-that-need-you.ts"
import { createProjectList } from "@/features/projects/api/project-list.ts"
import { createRequirementsThatNeedYou } from "@/features/requirements/api/requirements-that-need-you.ts"
import { NewRequirementComposerBox } from "@/features/requirements/components/new-requirement-composer-box.tsx"
import { greetingForHour } from "@/lib/greeting-for-hour.ts"
import { projectHomeRequirementPanelPath, projectTabPath } from "@/lib/screen-paths.ts"
import { tabWithTheRestOfNeedsYou } from "@/lib/tab-with-the-rest-of-needs-you.ts"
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
 * A project's Home: a greeting in the middle, up to two cards for what needs the user, and the box
 * for a new requirement at the bottom. Made anew for each project.
 */
export function ProjectHomeTab() {
  const params = useParams<{ project: string }>()
  return (
    <Show when={params.project as ProjectId} keyed>
      {(project) => <ProjectHome project={project} />}
    </Show>
  )
}

/** The branch that the work of a new requirement merges into. */
function BranchOfTheProject(props: { project: ProjectId }) {
  const projects = createProjectList()
  const branch = () => projects().find((project) => project.id === props.project)?.forge?.branch
  return (
    <Show when={branch()}>
      {(name) => (
        <ComposerContextItem icon={<SolarIcon name="git-branch" size={16} />}>
          {name()}
        </ComposerContextItem>
      )}
    </Show>
  )
}

/**
 * The things that wait for the user: the tool calls first (an agent waits on each), then the
 * requirements. The card for the rest opens the Requirements tab, or the Permissions tab when only
 * tool calls are left.
 */
function ThingsThatNeedYou(props: { project: ProjectId }) {
  const toolCalls = createToolCallsThatNeedYou(props.project)
  const requirements = createRequirementsThatNeedYou(props.project)
  const items = () => [...toolCalls(), ...requirements()]
  return (
    <Loading>
      <NeedsYouCards
        items={items()}
        moreHref={projectTabPath(
          props.project,
          tabWithTheRestOfNeedsYou({
            toolCalls: toolCalls().length,
            requirements: requirements().length,
          }),
        )}
      />
    </Loading>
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
    <div class="flex w-full grow flex-col items-center px-8">
      <div class="flex w-full grow flex-col items-center justify-center gap-10 py-10">
        <div class="flex flex-col items-center gap-6 text-center">
          <QuietAgentOsMark />
          <h2 class="text-2xl font-medium tracking-tight text-zinc-900">
            {greetingForHour(new Date().getHours())}. What do you want built?
          </h2>
        </div>
        <ThingsThatNeedYou project={props.project} />
      </div>
      <div class="w-full max-w-3xl pb-6">
        <NewRequirementComposerBox
          project={props.project}
          context={<BranchOfTheProject project={props.project} />}
          openNewRequirement={openNewRequirement}
          focusAtStart={location.state?.focusNewRequirementBox === true}
          onFocusedAtStart={() => navigate(location.pathname, { replace: true, state: {} })}
        />
      </div>
    </div>
  )
}
