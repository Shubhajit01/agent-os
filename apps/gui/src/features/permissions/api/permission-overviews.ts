import {
  type PermissionOverview,
  type PermissionRequest,
  type Task,
  type TaskId,
  taskNumberText,
} from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"
import {
  taskNumberAndTitle,
  type WorkNumberLinks,
  workNumberLinksOf,
} from "@/lib/work-number-links.ts"

/** One project's level, rules and waiting tool calls, with its tasks. */
export interface ProjectPermissions {
  readonly project: typeof ProjectSummary.Type
  readonly overview: PermissionOverview
  readonly tasks: ReadonlyArray<Task>
  /** The links of the project's tasks. */
  readonly numberLinks: WorkNumberLinks
}

/** A tool call that waits for the user, with what the GUI shows around it. */
export interface WaitingToolCall {
  readonly project: typeof ProjectSummary.Type
  readonly request: PermissionRequest
  /** `TASK-12 Add the export API` */
  readonly taskNumberAndTitle: string
  readonly numberLinks: WorkNumberLinks
}

const loadProjectPermissions = (daemon: DaemonClient) =>
  Effect.gen(function* () {
    const projects = yield* daemon["project.list"]()
    return yield* Effect.forEach(
      projects.filter((project) => project.status === "ok"),
      (project) =>
        Effect.all(
          {
            project: Effect.succeed(project),
            overview: daemon["permission.overview"]({ project: project.id }),
            tasks: daemon["task.list"]({ project: project.id }),
          },
          { concurrency: "unbounded" },
        ).pipe(
          Effect.map((loaded) => ({
            ...loaded,
            numberLinks: workNumberLinksOf(project.id, { tasks: loaded.tasks }),
          })),
        ),
      { concurrency: "unbounded" },
    )
  })

const wordsForTask = (
  permissions: ProjectPermissions,
  id: TaskId,
  wordsOf: (task: Task) => string,
): string => {
  const task = permissions.tasks.find((candidate) => candidate.id === id)
  return task === undefined ? id : wordsOf(task)
}

/** `TASK-12`, or the ID of a task that the list does not have. */
export const numberOfTask = (permissions: ProjectPermissions, task: TaskId): string =>
  wordsForTask(permissions, task, taskNumberText)

/** Every waiting tool call of every project, oldest first. */
export const waitingToolCallsOf = (
  all: ReadonlyArray<ProjectPermissions>,
): ReadonlyArray<WaitingToolCall> =>
  all
    .flatMap((permissions) =>
      permissions.overview.waitingRequests.map((request) => ({
        project: permissions.project,
        request,
        taskNumberAndTitle: wordsForTask(permissions, request.task, taskNumberAndTitle),
        numberLinks: permissions.numberLinks,
      })),
    )
    .sort((a, b) => a.request.askedAt.epochMilliseconds - b.request.askedAt.epochMilliseconds)

/**
 * Each project's permissions. They load again after each event of `daemon.watch`, which reports
 * waiting tool calls and changed rules or levels. Read it under `Loading`.
 */
export function createProjectPermissions(): Accessor<ReadonlyArray<ProjectPermissions>> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(loadProjectPermissions(daemon))
  })
}
