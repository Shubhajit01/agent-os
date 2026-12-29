import {
  type PauseReason,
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
import { repairOfPause } from "@/features/tasks/utils/paused-project.ts"
import { problemInWords, taskFailureInWords } from "@/features/tasks/utils/problem-in-words.ts"
import { projectHomeRequirementPanelPath } from "@/lib/screen-paths.ts"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { LinkStack, LinkStackRow } from "@/ui/link-stack.tsx"

interface Told<Tag extends ProjectAnnouncement["_tag"]> {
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

function Words(props: { children: JSX.Element }) {
  return <p class="text-sm leading-relaxed wrap-anywhere text-zinc-800">{props.children}</p>
}

function Announced(props: { children: JSX.Element }) {
  return <div class="flex max-w-[86%] flex-col items-start gap-2">{props.children}</div>
}

function EveryRequirementDone(props: Told<"EveryRequirementDone">) {
  return (
    <Announced>
      <Words>
        {props.announcement.doneRequirements === 1
          ? "The requirement is done."
          : `All ${props.announcement.doneRequirements} requirements are done.`}{" "}
        Run the app and test it.
      </Words>
      <Show when={props.isNewestOfItsSubject}>
        <div class="flex items-center gap-2">
          <AppRunControls project={props.project} />
        </div>
      </Show>
    </Announced>
  )
}

function RequirementDone(props: Told<"RequirementDone">) {
  const requirement = () => requirementOf(props.requirements, props.announcement.requirement)
  const merged = () => {
    const count = props.announcement.mergedTasks
    return count === 1 ? "1 task merged." : `${count} tasks merged.`
  }
  return (
    <Show when={requirement()}>
      {(done) => (
        <Announced>
          <Words>
            {requirementNumberText(done())} is done. {merged()}
          </Words>
          <LinkStack label="Done requirement">
            <LinkStackRow href={projectHomeRequirementPanelPath(props.project, done().id)}>
              <span class="truncate font-medium">{requirementDisplayName(done())}</span>
            </LinkStackRow>
          </LinkStack>
        </Announced>
      )}
    </Show>
  )
}

function TaskFailed(props: Told<"TaskFailed">) {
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
        <Announced>
          <Words>
            {taskNumberText(failed())} {failed().spec.title} failed.{" "}
            {taskFailureInWords(props.announcement.reason)}
          </Words>
          <Show when={retriableTask()}>
            {(retriable) => (
              <Button onClick={() => retrying.retryTask(props.project, retriable())}>
                Try again
              </Button>
            )}
          </Show>
        </Announced>
      )}
    </Show>
  )
}

const isSamePause = (now: PauseReason | undefined, told: PauseReason): boolean =>
  now?._tag === "PausedByError" &&
  told._tag === "PausedByError" &&
  now.errorCode === told.errorCode &&
  now.task === told.task

function WorkPaused(props: Told<"WorkPaused">) {
  const pausing = createSchedulerPausing()
  const why = () => {
    const { reason } = props.announcement
    if (reason._tag !== "PausedByError") return "Work is paused."
    const task = taskOf(props.tasks, reason.task)
    const problem = problemInWords(reason.errorCode, reason.message)
    return task === undefined
      ? `Work is paused: ${problem}`
      : `Work is paused. ${taskNumberText(task)} met an error: ${problem}`
  }
  const isStillOn = () =>
    props.isNewestOfItsSubject && isSamePause(props.scheduler.reason, props.announcement.reason)
  return (
    <Announced>
      <Words>{why()}</Words>
      <Show when={isStillOn()}>
        <div class="flex items-center gap-2">
          <Show when={repairOfPause(props.announcement.reason)}>
            {(repair) => <ButtonLink href={repair().href}>{repair().label}</ButtonLink>}
          </Show>
          <Button onClick={() => pausing.resumeProject(props.project)}>Resume</Button>
        </div>
      </Show>
    </Announced>
  )
}

/**
 * What the project told the user in the chat: the words, and the button that helps with it while
 * it still does.
 */
export function ProjectAnnouncementMessage(props: Told<ProjectAnnouncement["_tag"]>) {
  return (
    <Switch>
      <Match when={props.announcement._tag === "EveryRequirementDone"}>
        <EveryRequirementDone {...(props as Told<"EveryRequirementDone">)} />
      </Match>
      <Match when={props.announcement._tag === "RequirementDone"}>
        <RequirementDone {...(props as Told<"RequirementDone">)} />
      </Match>
      <Match when={props.announcement._tag === "TaskFailed"}>
        <TaskFailed {...(props as Told<"TaskFailed">)} />
      </Match>
      <Match when={props.announcement._tag === "WorkPaused"}>
        <WorkPaused {...(props as Told<"WorkPaused">)} />
      </Match>
    </Switch>
  )
}
