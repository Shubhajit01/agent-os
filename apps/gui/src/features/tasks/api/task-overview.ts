import {
  type Requirement,
  requirementNumberText,
  type TaskInList,
  taskCanBeRetried,
  taskNumberText,
} from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"
import { workNumberLinksOf } from "@/lib/work-number-links.ts"
import type { ProjectScheduler, TaskRow } from "../utils/task-groups.ts"

/** Every task of every project, and each project's scheduler. */
export interface TaskOverview {
  readonly rows: ReadonlyArray<TaskRow>
  readonly schedulers: ReadonlyArray<ProjectScheduler>
  /** How many projects Agent OS can read; 0 means the user has not added one yet. */
  readonly readableProjectCount: number
}

const unfinishedDependencyNumbers = (task: TaskInList, projectTasks: ReadonlyArray<TaskInList>) =>
  task.dependsOn.flatMap((dependencyId) => {
    const dependency = projectTasks.find((candidate) => candidate.id === dependencyId)
    return dependency === undefined || dependency.status === "done"
      ? []
      : [taskNumberText(dependency)]
  })

const failedDependencyNumber = (task: TaskInList, projectTasks: ReadonlyArray<TaskInList>) => {
  const failedDependency = projectTasks.find(
    (candidate) => candidate.status === "failed" && task.dependsOn.includes(candidate.id),
  )
  return failedDependency === undefined ? undefined : taskNumberText(failedDependency)
}

const canBeRetried = (task: TaskInList, requirement: Requirement | undefined): boolean =>
  requirement !== undefined && taskCanBeRetried(task, requirement)

/** One project's task rows, its requirements and its scheduler. */
export const loadTasksOfProject = (daemon: DaemonClient, project: typeof ProjectSummary.Type) =>
  Effect.all(
    {
      projectTasks: daemon["task.list"]({ project: project.id }),
      requirements: daemon["requirement.list"]({ project: project.id }),
      discussions: daemon["discussion.list"]({ project: project.id }),
      scheduler: daemon["scheduler.status"]({ project: project.id }),
    },
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map(({ projectTasks, requirements, discussions, scheduler }) => {
      const numberLinks = workNumberLinksOf(project.id, { requirements, tasks: projectTasks })
      const requirementById = new Map(
        requirements.map((requirement) => [requirement.id, requirement]),
      )
      const requirementNumberOf = (task: TaskInList) => {
        const requirement = requirementById.get(task.requirementId)
        return requirement === undefined ? "" : requirementNumberText(requirement)
      }
      return {
        requirements,
        scheduler: {
          project: project.id,
          projectName: project.name,
          numberLinks,
          status: scheduler,
        },
        rows: projectTasks.map(
          (task): TaskRow => ({
            project,
            requirementNumber: requirementNumberOf(task),
            numberLinks,
            task,
            blockingQuestion: discussions.find(
              (discussion) => discussion.status === "open" && discussion.blocks.includes(task.id),
            ),
            projectIsPaused: scheduler.paused,
            canBeRetried: canBeRetried(task, requirementById.get(task.requirementId)),
            failedDependencyNumber: failedDependencyNumber(task, projectTasks),
            unfinishedDependencyNumbers: unfinishedDependencyNumbers(task, projectTasks),
          }),
        ),
      }
    }),
  )

const loadTaskOverview = (daemon: DaemonClient) =>
  Effect.gen(function* () {
    const projects = yield* daemon["project.list"]()
    const eachProject = yield* Effect.forEach(
      projects.filter((project) => project.status === "ok"),
      (project) => loadTasksOfProject(daemon, project),
      { concurrency: "unbounded" },
    )
    return {
      rows: eachProject.flatMap((project) => project.rows),
      schedulers: eachProject.map((project) => project.scheduler),
      readableProjectCount: eachProject.length,
    }
  })

export const taskOverviewQuestion: DaemonQuestion<TaskOverview> = {
  key: "tasks of every project",
  ask: loadTaskOverview,
}

/**
 * The data of a project's Tasks tab. It loads again after each event of `daemon.watch`, which also reports a
 * scheduler that pauses or resumes. Read it under `Loading`.
 */
export function createTaskOverview(): Accessor<TaskOverview> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    return taskOverviewQuestion
  })
}
