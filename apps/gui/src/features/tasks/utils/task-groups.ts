import type { Discussion, ProjectId, SchedulerStatus, Task } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { type ProjectChoice, projectIsShown } from "@/lib/project-choice.ts"

/** One task on the Tasks page, with what the page shows about it. */
export interface TaskRow {
  readonly project: typeof ProjectSummary.Type
  readonly requirementText: string
  readonly task: Task
  /** The open question that blocks the task, if any. */
  readonly blockingQuestion: Discussion | undefined
  /** The titles of the tasks it needs that are not done yet, in `dependsOn` order. */
  readonly unfinishedDependencyTitles: ReadonlyArray<string>
}

/** The scheduler of one project, for the page's header. */
export interface ProjectScheduler {
  readonly project: ProjectId
  readonly projectName: string
  readonly status: SchedulerStatus
}

/** The groups of the Tasks page, in the order the page shows them. */
export type TaskGroupName = "WaitingForYou" | "Running" | "InReview" | "Planned" | "Merged"

export interface TaskGroup {
  readonly name: TaskGroupName
  readonly rows: ReadonlyArray<TaskRow>
}

const TASK_GROUP_ORDER: ReadonlyArray<TaskGroupName> = [
  "WaitingForYou",
  "Running",
  "InReview",
  "Planned",
  "Merged",
]

/** The group of a task; `undefined` for a discarded task, which the page does not show. */
export const groupOfTask = (row: TaskRow): TaskGroupName | undefined => {
  if (row.task.status === "discarded") return undefined
  if (row.task.status === "failed" || row.blockingQuestion !== undefined) return "WaitingForYou"
  switch (row.task.status) {
    case "claimed":
    case "running":
    case "verified":
      return "Running"
    case "in_review":
      return "InReview"
    case "done":
      return "Merged"
    case "planned":
      return "Planned"
  }
}

/** Every group, with the tasks of the chosen project; empty groups stay, with no rows. */
export const groupTasks = (
  rows: ReadonlyArray<TaskRow>,
  choice: ProjectChoice,
): ReadonlyArray<TaskGroup> => {
  const shownRows = rows.filter((row) => projectIsShown(choice, row.project.id))
  return TASK_GROUP_ORDER.map((name) => ({
    name,
    rows: shownRows.filter((row) => groupOfTask(row) === name),
  }))
}

/** The line under a task's title: what it waits for or does now. */
export const taskNote = (row: TaskRow): string => {
  const { task } = row
  if (row.blockingQuestion !== undefined) return `Question: ${row.blockingQuestion.question}`
  switch (task.status) {
    case "failed":
      return task.note ?? "Failed"
    case "claimed":
      return "An agent is starting"
    case "running":
      return task.attempts > 1 ? `Running, attempt ${task.attempts}` : "Running"
    case "verified":
      return "Done by the agent, the PR opens next"
    case "in_review":
      return task.pr === undefined ? "In review" : `PR #${task.pr.number} in review`
    case "done":
      return task.pr === undefined ? "Merged" : `PR #${task.pr.number} merged`
    case "planned": {
      const [firstNeeded] = row.unfinishedDependencyTitles
      return firstNeeded === undefined ? "Ready to start" : `Starts after ${firstNeeded}`
    }
    default:
      return ""
  }
}

/** "2 agents working", "1 agent working" or "No agent working", over every project (not only the chosen tab). */
export const workingAgentsText = (schedulers: ReadonlyArray<ProjectScheduler>): string => {
  const working = schedulers.reduce(
    (count, scheduler) => count + scheduler.status.inFlight.length,
    0,
  )
  if (working === 0) return "No agent working"
  return `${working} ${working === 1 ? "agent" : "agents"} working`
}

/** Whether every project's scheduler is paused: then the page offers "Resume all". */
export const everySchedulerIsPaused = (schedulers: ReadonlyArray<ProjectScheduler>): boolean =>
  schedulers.length > 0 && schedulers.every((scheduler) => scheduler.status.paused)

const PAUSE_REASON_IN_WORDS: Readonly<Record<string, string>> = {
  ForgeNotConnected: "no forge is connected",
  ForgeConnectionStoreError: "Agent OS cannot read the forge connection",
}

/**
 * The daemon's pause reason in the user's words. The daemon gives an error as "Tag: text" or
 * "Tag": a known tag gets its own words, any other tag is left out and its text stays.
 */
export const pauseReasonInWords = (reason: string): string => {
  const taggedError = /^([A-Z][A-Za-z]+)(?:: (.+))?$/s.exec(reason)
  if (taggedError === null) return reason
  const [, tag = "", text] = taggedError
  return PAUSE_REASON_IN_WORDS[tag] ?? text ?? "an error stopped it"
}

const pausedNoteOf = (projectName: string, reason: string | undefined): string => {
  if (reason === undefined || reason === "") return `${projectName} is paused`
  if (reason.toLowerCase().startsWith("paused")) return `${projectName}: ${reason}`
  return `${projectName} is paused: ${pauseReasonInWords(reason)}`
}

/**
 * One line for each paused project: "shop-api is paused: no forge is connected". A reason that already
 * says "paused" (a pause by the user) is not said twice: "shop-api: paused by the user".
 */
export const pausedProjectNotes = (
  schedulers: ReadonlyArray<ProjectScheduler>,
): ReadonlyArray<string> =>
  schedulers
    .filter((scheduler) => scheduler.status.paused)
    .map((scheduler) => pausedNoteOf(scheduler.projectName, scheduler.status.reason))
