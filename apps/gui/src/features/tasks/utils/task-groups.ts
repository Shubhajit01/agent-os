import type { Discussion, ProjectId, SchedulerStatus, Task } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { type ProjectChoice, projectIsShown } from "@/lib/project-choice.ts"
import { lastAttemptProblemInWords, taskFailureInWords } from "./problem-in-words.ts"

/** One task on the Tasks page, with what the page shows about it. */
export interface TaskRow {
  readonly project: typeof ProjectSummary.Type
  readonly requirementName: string
  readonly task: Task
  /** The open question that blocks the task, if any. */
  readonly blockingQuestion: Discussion | undefined
  /** The titles of the tasks it needs that are not done yet, in `dependsOn` order. */
  readonly unfinishedDependencyTitles: ReadonlyArray<string>
  /** No task of the project starts until the user resumes it. */
  readonly projectIsPaused: boolean
}

/** The scheduler of one project, for the page's header. */
export interface ProjectScheduler {
  readonly project: ProjectId
  readonly projectName: string
  readonly status: SchedulerStatus
}

/** The groups of the Tasks page, in the order the page shows them. */
export type TaskGroupName = "WaitingForYou" | "Running" | "InReview" | "Planned" | "Done"

export interface TaskGroup {
  readonly name: TaskGroupName
  readonly rows: ReadonlyArray<TaskRow>
}

const TASK_GROUP_ORDER: ReadonlyArray<TaskGroupName> = [
  "WaitingForYou",
  "Running",
  "InReview",
  "Planned",
  "Done",
]

/** Whether an agent has the task now: it starts, or it works. */
export const agentWorksOnTask = (task: Task): boolean =>
  task.status === "claimed" || task.status === "running"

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
      return "Done"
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

/** The same tasks in one list: first what waits for the user, then what runs; done tasks are last. */
export const tasksInOneList = (
  rows: ReadonlyArray<TaskRow>,
  choice: ProjectChoice,
): ReadonlyArray<TaskRow> => groupTasks(rows, choice).flatMap((group) => group.rows)

/**
 * Whether the task's changes are merged. A task can also be done because the agent found nothing to
 * change: then it has the agent's note, and a PR of an earlier attempt that was not merged.
 */
export const taskIsMerged = (task: Task): boolean =>
  task.status === "done" && task.pr !== undefined && task.note === undefined

const plannedTaskNote = (row: TaskRow): string => {
  const [firstNeeded] = row.unfinishedDependencyTitles
  if (row.task.note !== undefined) return lastAttemptProblemInWords(row.task.note)
  if (firstNeeded !== undefined) return `Starts after ${firstNeeded}`
  return row.projectIsPaused ? "Starts when you resume the project" : "Ready to start"
}

/** The line under a task's title: what it waits for or does now. */
export const taskNote = (row: TaskRow): string => {
  const { task } = row
  if (row.blockingQuestion !== undefined) return `Question: ${row.blockingQuestion.question}`
  switch (task.status) {
    case "failed":
      return taskFailureInWords(task.note)
    case "claimed":
      return "An agent is starting"
    case "running":
      return task.attempts > 1
        ? `The agent works on it, attempt ${task.attempts}`
        : "The agent works on it"
    case "verified":
      return "Done by the agent, the PR opens next"
    case "in_review":
      return task.pr === undefined ? "In review" : `PR #${task.pr.number} in review`
    case "done":
      return taskIsMerged(task)
        ? `PR #${task.pr?.number} merged`
        : "The agent found nothing to change"
    case "planned":
      return plannedTaskNote(row)
    default:
      return ""
  }
}

/** The agents at work over every project, not only the chosen tab. */
export const workingAgentCount = (schedulers: ReadonlyArray<ProjectScheduler>): number =>
  schedulers.reduce((count, scheduler) => count + scheduler.status.inFlight.length, 0)

/** "2 agents working", "1 agent working" or "No agent working". */
export const workingAgentsText = (schedulers: ReadonlyArray<ProjectScheduler>): string => {
  const working = workingAgentCount(schedulers)
  if (working === 0) return "No agent working"
  return `${working} ${working === 1 ? "agent" : "agents"} working`
}

/** Whether every project's scheduler is paused: then the page offers "Resume all". */
export const everySchedulerIsPaused = (schedulers: ReadonlyArray<ProjectScheduler>): boolean =>
  schedulers.length > 0 && schedulers.every((scheduler) => scheduler.status.paused)
