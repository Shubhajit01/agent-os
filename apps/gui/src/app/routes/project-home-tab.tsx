import type { ProjectId, RequirementId } from "@agent-os/domain"
import { useLocation, useNavigate, useParams } from "@solidjs/router"
import { Loading, Show } from "solid-js"
import { QuietAgentOsMark } from "@/components/agent-os-mark.tsx"
import { NeedsYouRows } from "@/components/needs-you-rows.tsx"
import { createToolCallsThatNeedYou } from "@/features/permissions/api/tool-calls-that-need-you.ts"
import { createRequirementsThatNeedYou } from "@/features/requirements/api/requirements-that-need-you.ts"
import { NewRequirementComposerBox } from "@/features/requirements/components/new-requirement-composer-box.tsx"
import { greetingForHour } from "@/lib/greeting-for-hour.ts"
import { createProjectList } from "@/lib/project-list.ts"
import { projectHomeRequirementPanelPath, projectTabPath } from "@/lib/screen-paths.ts"
import { tabWithTheRestOfNeedsYou } from "@/lib/tab-with-the-rest-of-needs-you.ts"
import { ComposerContextItem } from "@/ui/composer.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"

/** The history state that opens a new requirement's panel with the first chat message. */
export interface NewRequirementOpening {
  readonly firstMessage: string
}

/** The history state that opens a project's Home with the cursor in the box for a new requirement. */
export interface ProjectHomeOpening {
  readonly focusNewRequirementBox: boolean
}

/**
 * A project's Home: a greeting in the middle, and at the bottom up to two rows for what needs the
 * user, above the box for a new requirement. Made anew for each project.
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
 * requirements. The row for the rest opens the Requirements tab, or the Permissions tab when no
 * requirement waits.
 */
function ThingsThatNeedYou(props: { project: ProjectId }) {
  const toolCalls = createToolCallsThatNeedYou(props.project)
  const requirements = createRequirementsThatNeedYou(props.project)
  const items = () => [...toolCalls(), ...requirements()]
  return (
    <Loading fallback={<WaitingForContent label="Loading what needs you" />}>
      <NeedsYouRows
        items={items()}
        moreHref={projectTabPath(props.project, tabWithTheRestOfNeedsYou(requirements().length))}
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
      <div class="flex w-full grow flex-col items-center justify-center gap-6 py-10 text-center">
        <QuietAgentOsMark />
        <h2 class="text-2xl font-medium tracking-tight text-zinc-900">
          {greetingForHour(new Date().getHours())}. What do you want built?
        </h2>
      </div>
      <div class="flex w-full max-w-3xl flex-col gap-3 pb-6">
        <ThingsThatNeedYou project={props.project} />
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
