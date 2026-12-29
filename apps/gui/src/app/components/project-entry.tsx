import type { ProjectId, Requirement, SchedulerStatus, TaskInList } from "@agent-os/domain"
import { Match, Show, Switch } from "solid-js"
import type { ProjectEntry } from "@/features/chat/utils/chat-messages.ts"
import { createSchedulerPausing } from "@/features/tasks/stores/scheduler-pausing.ts"
import { Button } from "@/ui/button.tsx"
import { ProjectAnnouncementMessage } from "./project-announcement.tsx"
import { ProposalCardMessage } from "./project-proposal-card.tsx"

export interface ProjectEntryProps {
  project: ProjectId
  entry: ProjectEntry
  isNewestOfItsSubject: boolean
  requirements: ReadonlyArray<Requirement>
  tasks: ReadonlyArray<TaskInList>
  scheduler: SchedulerStatus
}

/** The agent paused the work because the user asked: "Resume" while that pause is on. */
function WorkPausedFromChat(props: ProjectEntryProps) {
  const pausing = createSchedulerPausing()
  const isStillOn = () =>
    props.isNewestOfItsSubject && props.scheduler.reason?._tag === "PausedByUser"
  return (
    <div class="flex max-w-[86%] flex-col items-start gap-2">
      <p class="text-sm leading-relaxed text-zinc-800">Work is paused.</p>
      <Show when={isStillOn()}>
        <Button onClick={() => pausing.resumeProject(props.project)}>Resume</Button>
      </Show>
    </div>
  )
}

/** What the project put in the chat besides the talk: news, a card, or a pause. */
export function ProjectEntryMessage(props: ProjectEntryProps) {
  const announcement = () =>
    props.entry._tag === "Announcement" ? props.entry.announcement : undefined
  const card = () => (props.entry._tag === "Proposal" ? props.entry.card : undefined)
  return (
    <Switch>
      <Match when={announcement()}>
        {(told) => (
          <ProjectAnnouncementMessage
            project={props.project}
            announcement={told()}
            isNewestOfItsSubject={props.isNewestOfItsSubject}
            requirements={props.requirements}
            tasks={props.tasks}
            scheduler={props.scheduler}
          />
        )}
      </Match>
      <Match when={card()}>
        {(proposed) => (
          <ProposalCardMessage
            project={props.project}
            card={proposed()}
            requirements={props.requirements}
            tasks={props.tasks}
          />
        )}
      </Match>
      <Match when={props.entry._tag === "WorkPausedFromChat"}>
        <WorkPausedFromChat {...props} />
      </Match>
    </Switch>
  )
}
