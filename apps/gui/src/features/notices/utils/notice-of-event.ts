import type { DaemonEvent, ProjectId, RequirementId, TaskId, TaskInList } from "@agent-os/domain"
import {
  projectHomeRequirementPanelPath,
  projectRequirementPanelPath,
  projectTabPath,
  taskGraphPath,
} from "@/lib/screen-paths.ts"
import { taskNumberAndTitle } from "@/lib/work-number-links.ts"
import type { Notice } from "@/ui/notice-region.tsx"

/** Something that the user must hear of on any page, before its names are known. */
export type NoticeSubject =
  | {
      readonly _tag: "TasksPlanned"
      readonly project: ProjectId
      readonly requirement: RequirementId
      readonly taskCount: number
    }
  | {
      readonly _tag: "PlanningFailed"
      readonly project: ProjectId
      readonly requirement: RequirementId
    }
  | { readonly _tag: "WorkPausedByError"; readonly project: ProjectId }
  | { readonly _tag: "TaskFailed"; readonly project: ProjectId; readonly task: TaskId }

/** The names that a notice shows. */
export interface NamesInNotice {
  readonly projectName: string
  readonly requirementNumberAndName: (id: RequirementId) => string
  readonly task: (id: TaskId) => TaskInList | undefined
}

/**
 * What the user hears of an event; nothing for most of them. `projectWasPaused`: before this event.
 * A status comes many times while a project is paused, and only the first one is news.
 */
export const noticeSubjectOfEvent = (
  event: DaemonEvent,
  projectWasPaused: boolean,
): NoticeSubject | undefined => {
  switch (event._tag) {
    case "PlanningProgressChanged": {
      const { project, progress } = event
      if (progress._tag === "TasksPlanned") {
        const { requirement, taskCount } = progress
        return { _tag: "TasksPlanned", project, requirement, taskCount }
      }
      return progress._tag === "PlanningFailed"
        ? { _tag: "PlanningFailed", project, requirement: progress.requirement }
        : undefined
    }
    case "SchedulerStatusChanged":
      return event.status.reason?._tag === "PausedByError" && !projectWasPaused
        ? { _tag: "WorkPausedByError", project: event.project }
        : undefined
    case "ProjectChangeApplied": {
      const { change } = event.entry
      return change.type === "task.failed"
        ? { _tag: "TaskFailed", project: event.project, task: change.payload.task }
        : undefined
    }
    default:
      return undefined
  }
}

/** The page where the user sees more of `subject`, or can act. */
const pageOf = (subject: NoticeSubject, names: NamesInNotice): string => {
  switch (subject._tag) {
    case "TasksPlanned":
      return taskGraphPath(subject.project, subject.requirement)
    case "PlanningFailed":
      return projectRequirementPanelPath(subject.project, subject.requirement)
    case "WorkPausedByError":
      return projectTabPath(subject.project, "tasks")
    case "TaskFailed": {
      const requirement = names.task(subject.task)?.requirementId
      return requirement === undefined
        ? projectTabPath(subject.project, "tasks")
        : taskGraphPath(subject.project, requirement, subject.task)
    }
  }
}

export const noticeOf = (subject: NoticeSubject, names: NamesInNotice): Notice => {
  const href = pageOf(subject, names)
  switch (subject._tag) {
    case "TasksPlanned":
      return {
        kind: "GoodNews",
        title: `${subject.taskCount} ${subject.taskCount === 1 ? "task" : "tasks"} planned`,
        description: names.requirementNumberAndName(subject.requirement),
        link: { label: "See the tasks", href },
      }
    case "PlanningFailed":
      return {
        kind: "Problem",
        title: "Planning failed",
        description: names.requirementNumberAndName(subject.requirement),
        link: { label: "See why", href },
      }
    case "WorkPausedByError":
      return {
        kind: "Problem",
        title: `${names.projectName} is paused`,
        description: "No new task starts before you resume.",
        link: { label: "See why", href },
      }
    case "TaskFailed": {
      const task = names.task(subject.task)
      return {
        kind: "Problem",
        title: "A task failed",
        description: task === undefined ? undefined : taskNumberAndTitle(task),
        link: { label: "See why", href },
      }
    }
  }
}

/** Whether the page at `path` shows the news already: then a notice only repeats it. */
export const pageShowsSubject = (path: string, subject: NoticeSubject): boolean => {
  const isUnder = (parent: string) => path === parent || path.startsWith(`${parent}/`)
  switch (subject._tag) {
    case "TasksPlanned":
    case "PlanningFailed":
      return (
        isUnder(projectRequirementPanelPath(subject.project, subject.requirement)) ||
        isUnder(projectHomeRequirementPanelPath(subject.project, subject.requirement)) ||
        isUnder(taskGraphPath(subject.project, subject.requirement))
      )
    case "WorkPausedByError":
      return isUnder(projectTabPath(subject.project, "tasks"))
    case "TaskFailed":
      return path === projectTabPath(subject.project, "tasks") || path.endsWith(`/${subject.task}`)
  }
}
