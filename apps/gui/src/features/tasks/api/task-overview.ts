import { requirementDisplayName, type Task } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"
import type { ProjectScheduler, TaskRow } from "../utils/task-groups.ts"

/** Every task of every project, and each project's scheduler. */
export interface TaskOverview {
  readonly rows: ReadonlyArray<TaskRow>
  readonly schedulers: ReadonlyArray<ProjectScheduler>
  /** How many projects Agent OS can read; 0 means the user has not added one yet. */
  readonly readableProjectCount: number
}

const unfinishedDependencyTitles = (task: Task, projectTasks: ReadonlyArray<Task>) =>
  task.dependsOn.flatMap((dependencyId) => {
    const dependency = projectTasks.find((candidate) => candidate.id === dependencyId)
    return dependency === undefined || dependency.status === "done" ? [] : [dependency.spec.title]
  })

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
      const requirementNames = new Map(
        requirements.map((requirement) => [requirement.id, requirementDisplayName(requirement)]),
      )
      return {
        requirements,
        scheduler: { project: project.id, projectName: project.name, status: scheduler },
        rows: projectTasks.map(
          (task): TaskRow => ({
            project,
            requirementName: requirementNames.get(task.requirementId) ?? "",
            task,
            blockingQuestion: discussions.find(
              (discussion) => discussion.status === "open" && discussion.blocks.includes(task.id),
            ),
            projectIsPaused: scheduler.paused,
            unfinishedDependencyTitles: unfinishedDependencyTitles(task, projectTasks),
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

/**
 * The data of a project's Tasks tab. It loads again after each event of `daemon.watch`, which also reports a
 * scheduler that pauses or resumes. Read it under `Loading`.
 */
export function createTaskOverview(): Accessor<TaskOverview> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(loadTaskOverview(daemon))
  })
}
