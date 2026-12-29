import type { ProjectId } from "@agent-os/domain"
import { useNavigate, useParams } from "@solidjs/router"
import { Loading, Show } from "solid-js"
import { ProjectAnnouncementMessage } from "@/app/components/project-announcement.tsx"
import { QuietAgentOsMark } from "@/components/agent-os-mark.tsx"
import { NeedsYouRows } from "@/components/needs-you-rows.tsx"
import { createProjectChatData } from "@/features/chat/api/project-chat.ts"
import { ProjectChatComposerBox } from "@/features/chat/components/project-chat-composer-box.tsx"
import { ProjectChatMessages } from "@/features/chat/components/project-chat-messages.tsx"
import { createProjectChatStore } from "@/features/chat/stores/project-chat.ts"
import { createToolCallsThatNeedYou } from "@/features/permissions/api/tool-calls-that-need-you.ts"
import { createChatAgent } from "@/features/requirements/api/chat-agent.ts"
import { createRequirementsThatNeedYou } from "@/features/requirements/api/requirements-that-need-you.ts"
import { AgentModelAndEffortChoice } from "@/features/requirements/components/agent-model-and-effort-choice.tsx"
import { AgentSignInNotice } from "@/features/requirements/components/agent-sign-in-notice.tsx"
import { greetingForHour } from "@/lib/greeting-for-hour.ts"
import { createProjectList } from "@/lib/project-list.ts"
import { projectHomeRequirementPanelPath, projectTabPath } from "@/lib/screen-paths.ts"
import { tabWithTheRestOfNeedsYou } from "@/lib/tab-with-the-rest-of-needs-you.ts"
import { ComposerContextItem } from "@/ui/composer.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"

/**
 * A project's Home: the chat with the project, and at the bottom up to two rows for what needs the
 * user, above the box of the chat. With no message yet, a greeting is in the middle. Made anew for
 * each project.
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

function Greeting() {
  return (
    <div class="flex w-full grow flex-col items-center justify-center gap-6 py-10 text-center">
      <QuietAgentOsMark />
      <h2 class="text-2xl font-medium tracking-tight text-zinc-900">
        {greetingForHour(new Date().getHours())}. What do you want to do?
      </h2>
    </div>
  )
}

function ProjectHome(props: { project: ProjectId }) {
  const navigate = useNavigate()
  const params = useParams<{ requirement?: string }>()
  const data = createProjectChatData(props.project)
  const chat = createProjectChatStore(props.project, data, (requirement) => {
    // Another panel is open over Home: the user is busy there.
    if (params.requirement === undefined) {
      navigate(projectHomeRequirementPanelPath(props.project, requirement))
    }
  })
  const agent = createChatAgent()
  const chatHasMessages = () =>
    chat.messages().length > 0 || chat.sentTextNotLoadedYet() !== undefined
  const agentModelAndEffort = () => (
    <Show when={agent()}>
      {(chatAgent) => (
        <AgentModelAndEffortChoice
          agent={chatAgent()}
          chosen={chat.chosenModelSettings()}
          chooseModel={(modelChoice) => chat.chooseModelChoice(modelChoice)}
          chooseEffortLimit={(limit) => chat.chooseEffortLimit(limit)}
          settingsOf="the chat"
        />
      )}
    </Show>
  )
  const signInNotice = () => (
    <Show when={agent()}>
      {(chatAgent) => <AgentSignInNotice agent={chatAgent().name} nextStep="Try again." />}
    </Show>
  )
  return (
    <div class="flex w-full grow flex-col items-center px-8">
      <Loading fallback={<WaitingForContent label="Loading the chat" />}>
        <Show when={chatHasMessages()} fallback={<Greeting />}>
          <ProjectChatMessages
            project={props.project}
            chat={chat}
            requirements={data().requirements}
            showAnnouncement={(announcement, isNewestOfItsSubject) => (
              <ProjectAnnouncementMessage
                project={props.project}
                announcement={announcement}
                isNewestOfItsSubject={isNewestOfItsSubject()}
                requirements={data().requirements}
                tasks={data().tasks}
                scheduler={data().scheduler}
              />
            )}
            signInNotice={signInNotice()}
          />
        </Show>
      </Loading>
      <div class="sticky bottom-0 flex w-full max-w-3xl flex-col gap-3 bg-white pb-6">
        <ThingsThatNeedYou project={props.project} />
        <Loading>
          {/* Read here first: the send button reads it where a pending value cannot wait. */}
          <Show when={{ hasAgent: agent() !== undefined }}>
            {(chatAgent) => (
              <ProjectChatComposerBox
                chat={chat}
                hasAgent={chatAgent().hasAgent}
                agentModelAndEffort={agentModelAndEffort()}
                context={<BranchOfTheProject project={props.project} />}
              />
            )}
          </Show>
        </Loading>
      </div>
    </div>
  )
}
