import {
  isSamePause,
  type ProjectAnnouncement,
  type ProjectId,
  type Requirement,
  type RequirementId,
  requirementDisplayName,
  requirementNumberText,
  type SchedulerStatus,
  type TaskId,
  type TaskInList,
  taskCanBeRetried,
  taskNumberText,
} from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { Match, Show, Switch } from "solid-js"
import { AppRunControls } from "@/features/app-run/components/app-run-controls.tsx"
import { createSchedulerPausing } from "@/features/tasks/stores/scheduler-pausing.ts"
import { createTaskRetrying } from "@/features/tasks/stores/task-retrying.ts"
import { repairOfPause, whyItPaused } from "@/features/tasks/utils/paused-project.ts"
import { taskFailureInWords } from "@/features/tasks/utils/problem-in-words.ts"
import { projectHomeRequirementPanelPath } from "@/lib/screen-paths.ts"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { LinkStack, LinkStackRow } from "@/ui/link-stack.tsx"

interface AnnouncementProps<Tag extends ProjectAnnouncement["_tag"]> {
  project: ProjectId
  announcement: Extract<ProjectAnnouncement, { _tag: Tag }>
  isNewestOfItsSubject: boolean
  requirements: ReadonlyArray<Requirement>
  tasks: ReadonlyArray<TaskInList>
  scheduler: SchedulerStatus
}

const requirementOf = (requirements: ReadonlyArray<Requirement>, id: RequirementId) =>
  requirements.find((requirement) => requirement.id === id)

const taskOf = (tasks: ReadonlyArray<TaskInList>, id: TaskId | undefined) =>
  tasks.find((task) => task.id === id)

function AnnouncementText(props: { children: JSX.Element }) {
  return <p class="text-sm leading-relaxed wrap-anywhere text-zinc-800">{props.children}</p>
}

function AnnouncementLayout(props: { children: JSX.Element }) {
  return <div class="flex max-w-[86%] flex-col items-start gap-2">{props.children}</div>
}

function EveryRequirementDone(props: AnnouncementProps<"EveryRequirementDone">) {
  return (
    <AnnouncementLayout>
      <AnnouncementText>
        {props.announcement.doneRequirements === 1
          ? "The requirement is done."
          : `All ${props.announcement.doneRequirements} requirements are done.`}{" "}
        Run the app and test it.
      </AnnouncementText>
      <Show when={props.isNewestOfItsSubject}>
        <div class="flex items-center gap-2">
          <AppRunControls project={props.project} />
        </div>
      </Show>
    </AnnouncementLayout>
  )
}

function RequirementDone(props: AnnouncementProps<"RequirementDone">) {
  const requirement = () => requirementOf(props.requirements, props.announcement.requirement)
  const merged = () => {
    const count = props.announcement.mergedTasks
    return count === 1 ? "1 task merged." : `${count} tasks merged.`
  }
  return (
    <Show when={requirement()}>
      {(done) => (
        <AnnouncementLayout>
          <AnnouncementText>
            {requirementNumberText(done())} is done. {merged()}
          </AnnouncementText>
          <LinkStack label="Done requirement">
            <LinkStackRow href={projectHomeRequirementPanelPath(props.project, done().id)}>
              <span class="truncate font-medium">{requirementDisplayName(done())}</span>
            </LinkStackRow>
          </LinkStack>
        </AnnouncementLayout>
      )}
    </Show>
  )
}

function TaskFailed(props: AnnouncementProps<"TaskFailed">) {
  const retrying = createTaskRetrying()
  const task = () => taskOf(props.tasks, props.announcement.task)
  const retriableTask = () => {
    const failed = task()
    if (failed === undefined || !props.isNewestOfItsSubject) return undefined
    const requirement = requirementOf(props.requirements, failed.requirementId)
    return requirement !== undefined && taskCanBeRetried(failed, requirement) ? failed : undefined
  }
  return (
    <Show when={task()}>
      {(failed) => (
        <AnnouncementLayout>
          <AnnouncementText>
            {taskNumberText(failed())} {failed().spec.title} failed.{" "}
            {taskFailureInWords(props.announcement.reason)}
          </AnnouncementText>
          <Show when={retriableTask()}>
            {(retriable) => (
              <Button onClick={() => retrying.retryTask(props.project, retriable())}>
                Try again
              </Button>
            )}
          </Show>
        </AnnouncementLayout>
      )}
    </Show>
  )
}

function WorkPaused(props: AnnouncementProps<"WorkPaused">) {
  const pausing = createSchedulerPausing()
  const why = () =>
    whyItPaused(props.announcement.reason, (id) => {
      const task = taskOf(props.tasks, id)
      return task === undefined ? undefined : taskNumberText(task)
    })
  const isStillOn = () =>
    props.isNewestOfItsSubject && isSamePause(props.scheduler.reason, props.announcement.reason)
  return (
    <AnnouncementLayout>
      <AnnouncementText>Work is paused. {why()}</AnnouncementText>
      <Show when={isStillOn()}>
        <div class="flex items-center gap-2">
          <Show when={repairOfPause(props.announcement.reason)}>
            {(repair) => <ButtonLink href={repair().href}>{repair().label}</ButtonLink>}
          </Show>
          <Button onClick={() => pausing.resumeProject(props.project)}>Resume</Button>
        </div>
      </Show>
    </AnnouncementLayout>
  )
}

/**
 * What the project told the user in the chat: the words, and the button that helps with it while
 * it still does.
 */
export function ProjectAnnouncementMessage(props: AnnouncementProps<ProjectAnnouncement["_tag"]>) {
  return (
    <Switch>
      <Match when={props.announcement._tag === "EveryRequirementDone"}>
        <EveryRequirementDone {...(props as AnnouncementProps<"EveryRequirementDone">)} />
      </Match>
      <Match when={props.announcement._tag === "RequirementDone"}>
        <RequirementDone {...(props as AnnouncementProps<"RequirementDone">)} />
      </Match>
      <Match when={props.announcement._tag === "TaskFailed"}>
        <TaskFailed {...(props as AnnouncementProps<"TaskFailed">)} />
      </Match>
      <Match when={props.announcement._tag === "WorkPaused"}>
        <WorkPaused {...(props as AnnouncementProps<"WorkPaused">)} />
      </Match>
    </Switch>
  )
}
