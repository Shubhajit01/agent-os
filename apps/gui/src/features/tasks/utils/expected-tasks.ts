import type { ProjectId, RequirementId, SchedulerStatus, Task } from "@agent-os/domain"
import { type ExpectedChange, expectedChangeOf } from "@/lib/expected-changes.ts"
import { requirementTaskGraphQuestion } from "../api/requirement-task-graph.ts"
import { taskOverviewQuestion } from "../api/task-overview.ts"
import type { ProjectScheduler, TaskRow } from "./task-groups.ts"

interface TaskDataChange {
  readonly row: (row: TaskRow) => TaskRow
  readonly scheduler: (scheduler: ProjectScheduler) => ProjectScheduler
}

const changeInTasksTab = ({ row, scheduler }: TaskDataChange): ExpectedChange =>
  expectedChangeOf(taskOverviewQuestion, (overview) => ({
    ...overview,
    rows: overview.rows.map(row),
    schedulers: overview.schedulers.map(scheduler),
  }))

const changeInGraph = (
  project: ProjectId,
  requirement: RequirementId,
  { row, scheduler }: TaskDataChange,
): ExpectedChange =>
  expectedChangeOf(requirementTaskGraphQuestion(project, requirement), (graph) => ({
    ...graph,
    rows: graph.rows.map(row),
    projectRows: graph.projectRows.map(row),
    scheduler: scheduler(graph.scheduler),
  }))

const pausedByUser = (status: SchedulerStatus): SchedulerStatus => ({
  ...status,
  paused: true,
  reason: { _tag: "PausedByUser" },
})

/** Resume also ends the wait for the agent's usage limit. */
const resumedByUser = ({
  reason: _reason,
  usageLimitWait: _usageLimitWait,
  ...status
}: SchedulerStatus): SchedulerStatus => ({ ...status, paused: false })

const changeOfScheduler = (
  project: ProjectId,
  shownGraph: RequirementId | undefined,
  {
    isPaused,
    statusAfter,
  }: {
    readonly isPaused: boolean
    readonly statusAfter: (status: SchedulerStatus) => SchedulerStatus
  },
): ReadonlyArray<ExpectedChange> => {
  const change: TaskDataChange = {
    scheduler: (scheduler) =>
      scheduler.project === project
        ? { ...scheduler, status: statusAfter(scheduler.status) }
        : scheduler,
    row: (row) => (row.project.id === project ? { ...row, projectIsPaused: isPaused } : row),
  }
  return [
    changeInTasksTab(change),
    ...(shownGraph === undefined ? [] : [changeInGraph(project, shownGraph, change)]),
  ]
}

export const pausedProject = (project: ProjectId, shownGraph: RequirementId | undefined) =>
  changeOfScheduler(project, shownGraph, { isPaused: true, statusAfter: pausedByUser })

export const resumedProject = (project: ProjectId, shownGraph: RequirementId | undefined) =>
  changeOfScheduler(project, shownGraph, { isPaused: false, statusAfter: resumedByUser })

const plannedAgain = ({ note: _note, ...task }: Task): Task => ({
  ...task,
  status: "planned",
  reworkRounds: 0,
  attemptsBeforeLastRetry: task.attempts,
  failedAttempts: 0,
})

/** Only a task that still shows as failed: an agent may work on it already. */
export const retriedTask = (project: ProjectId, retried: Task): ReadonlyArray<ExpectedChange> => {
  const change: TaskDataChange = {
    scheduler: (scheduler) => scheduler,
    row: (row) =>
      row.task.id === retried.id && row.task.status === "failed"
        ? { ...row, task: plannedAgain(row.task), canBeRetried: false }
        : row,
  }
  return [changeInTasksTab(change), changeInGraph(project, retried.requirementId, change)]
}
