import type { Discussion, ProjectId, SchedulerStatus, TaskInList } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import type { WorkNumberLinks } from "@/lib/work-number-links.ts"
import { lastAttemptProblemInWords, taskFailureInWords } from "./problem-in-words.ts"

/** One task on a project's Tasks tab, with what the page shows about it. */
export interface TaskRow {
  readonly project: typeof ProjectSummary.Type
  /** `REQ-3` */
  readonly requirementNumber: string
  /** The links of all numbers of the project: its requirements and tasks. */
  readonly numberLinks: WorkNumberLinks
  readonly task: TaskInList
  /** The open question that blocks the task, if any. */
  readonly blockingQuestion: Discussion | undefined
  /** The numbers (`TASK-12`) of the tasks it needs that are not done yet, in `dependsOn` order. */
  readonly unfinishedDependencyNumbers: ReadonlyArray<string>
  /** The number of the first task it needs that failed: it waits until the user retries that one. */
  readonly failedDependencyNumber: string | undefined
  /** The task failed, and its requirement is not replaced, cancelled or discarded. */
  readonly canBeRetried: boolean
  /** No task of the project starts until the user resumes it. */
  readonly projectIsPaused: boolean
}

/** The scheduler of one project, for the page's header. */
export interface ProjectScheduler {
  readonly project: ProjectId
  readonly projectName: string
  readonly numberLinks: WorkNumberLinks
  readonly status: SchedulerStatus
}

/** The groups of a project's Tasks tab, in the order the tab shows them. */
export type TaskGroupName = "WaitingForYou" | "Running" | "InReview" | "Planned" | "Done"

export interface TaskGroup {
  readonly name: TaskGroupName
  readonly rows: ReadonlyArray<TaskRow>
}

export const TASK_GROUP_ORDER: ReadonlyArray<TaskGroupName> = [
  "WaitingForYou",
  "Running",
  "InReview",
  "Planned",
  "Done",
]

/** Whether an agent has the task now: it starts, or it works. */
export const agentWorksOnTask = (task: TaskInList): boolean =>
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

/** Every group, with the tasks of `project`; empty groups stay, with no rows. */
export const groupTasks = (
  rows: ReadonlyArray<TaskRow>,
  project: ProjectId,
): ReadonlyArray<TaskGroup> => {
  const shownRows = rows.filter((row) => row.project.id === project)
  return TASK_GROUP_ORDER.map((name) => ({
    name,
    rows: shownRows.filter((row) => groupOfTask(row) === name),
  }))
}

/** The same tasks in one list: first what waits for the user, then what runs; done tasks are last. */
export const tasksInOneList = (
  rows: ReadonlyArray<TaskRow>,
  project: ProjectId,
): ReadonlyArray<TaskRow> => groupTasks(rows, project).flatMap((group) => group.rows)

/**
 * Whether the task's changes are merged. A task can also be done because the agent found nothing to
 * change: then it has the agent's note, and a PR of an earlier attempt that was not merged.
 */
export const taskIsMerged = (task: TaskInList): boolean =>
  task.status === "done" && task.pr !== undefined && task.note === undefined

const plannedTaskNote = (row: TaskRow): string => {
  const [firstNeeded] = row.unfinishedDependencyNumbers
  if (row.task.note !== undefined) return lastAttemptProblemInWords(row.task.note)
  if (row.failedDependencyNumber !== undefined)
    return `Waits for ${row.failedDependencyNumber}, which failed`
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
