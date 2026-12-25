import type { PermissionOverview, PermissionRequest, Task, TaskId } from "@agent-os/domain"
import type { ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"

/** One project's level, rules and waiting tool calls, with its task titles. */
export interface ProjectPermissions {
  readonly project: typeof ProjectSummary.Type
  readonly overview: PermissionOverview
  readonly tasks: ReadonlyArray<Task>
}

/** A tool call that waits for the user, with what the GUI shows around it. */
export interface WaitingToolCall {
  readonly project: typeof ProjectSummary.Type
  readonly request: PermissionRequest
  readonly taskTitle: string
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
        ),
      { concurrency: "unbounded" },
    )
  })

/** The title of a task of the project, or its ID when the list does not have it. */
export const titleOfTask = (permissions: ProjectPermissions, task: TaskId): string =>
  permissions.tasks.find((candidate) => candidate.id === task)?.spec.title ?? task

/** Every waiting tool call of every project, oldest first. */
export const waitingToolCallsOf = (
  all: ReadonlyArray<ProjectPermissions>,
): ReadonlyArray<WaitingToolCall> =>
  all
    .flatMap((permissions) =>
      permissions.overview.waitingRequests.map((request) => ({
        project: permissions.project,
        request,
        taskTitle: titleOfTask(permissions, request.task),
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
