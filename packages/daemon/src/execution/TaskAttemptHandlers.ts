import {
  type AgentUpdate,
  ClaimedTaskStatus,
  ClaimLost,
  type ProjectId,
  ProjectNotFound,
  type TaskId,
} from "@agent-os/domain"
import { ApiError, TaskRpcs, toApiError } from "@agent-os/protocol"
import { Effect, Schema, Stream } from "effect"
import { RunLog, type RunLogEntry } from "../agent/index.ts"
import { DeviceIdentity } from "../device/index.ts"
import { ForgeApi } from "../forge/index.ts"
import { ProjectRegistry } from "../project/index.ts"
import { ProjectStateStore } from "../state/index.ts"
import { Scheduler } from "./Scheduler.ts"

const isClaimedStatus = Schema.is(ClaimedTaskStatus)

/** One run log entry as a line: its kind and text for `agent-os logs`, the update for the GUI. */
export const runLogLineOf = (entry: RunLogEntry) => ({
  at: entry.at,
  kind: entry.update._tag,
  text: textOfAgentUpdate(entry.update),
  update: entry.update,
})

const textOfAgentUpdate = (update: AgentUpdate): string => {
  switch (update._tag) {
    case "Message":
    case "Thought":
      return update.text
    case "ToolCall":
      return `${update.status} ${update.kind}: ${update.title}`
    case "Plan":
      return update.entries.join("; ")
    case "TurnEnded":
      return update.stopReason
  }
}

/**
 * Handlers for `TaskRpcs`, the attempts of a task (docs/execution.md). Transport-free.
 * `task.logs` gives the attempt's run log (the last attempt by default), live until it ends.
 * `task.retry` plans a failed task again and wakes the project, so it starts at once when it is ready.
 * `task.gitCredential` answers only for a task that this device holds a claim on, and only for
 * the host of the project's forge: the helper of a work tree gets the forge token for one git
 * call while the attempt runs, and never after.
 */
export const TaskAttemptHandlersLive = TaskRpcs.toLayer(
  Effect.gen(function* () {
    const runLog = yield* RunLog
    const store = yield* ProjectStateStore
    const forge = yield* ForgeApi
    const registry = yield* ProjectRegistry
    const scheduler = yield* Scheduler
    const device = (yield* DeviceIdentity).deviceId

    const ensureThisDeviceRunsTask = (project: ProjectId, taskId: TaskId) =>
      Effect.gen(function* () {
        const task = yield* store.task(project, taskId)
        if (task.claimedBy !== device || !isClaimedStatus(task.status)) {
          return yield* new ClaimLost({ task: taskId })
        }
      })

    const ensureHostIsProjectForge = (project: ProjectId, host: string) =>
      Effect.gen(function* () {
        const record = (yield* registry.list).find((known) => known.record.id === project)?.record
        if (record === undefined) return yield* new ProjectNotFound({ project })
        if (new URL(record.forge.url).host !== host) {
          return yield* new ApiError({
            code: "NotTheForge",
            message: `${host} is not the forge of this project`,
          })
        }
      })

    return {
      "task.logs": ({ project, task, attempt }) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const attemptToShow = attempt ?? (yield* runLog.attempts(project, task)).at(-1)
            return attemptToShow === undefined
              ? Stream.empty
              : runLog.follow(project, task, attemptToShow).pipe(Stream.map(runLogLineOf))
          }),
        ),
      "task.retry": ({ project, task }) =>
        store
          .applyChange(
            project,
            { type: "task.retried", payload: { task } },
            { kind: "daemon", id: device },
          )
          .pipe(
            Effect.tap(() => scheduler.wake(project)),
            Effect.mapError((error) =>
              error._tag === "InvalidChange"
                ? new ApiError({ code: "TaskCannotBeRetried", message: error.reason })
                : toApiError(error, "named"),
            ),
          ),
      "task.gitCredential": ({ project, task, host }) =>
        Effect.gen(function* () {
          yield* ensureThisDeviceRunsTask(project, task)
          yield* ensureHostIsProjectForge(project, host)
          const auth = yield* forge.gitAuth
          return { username: auth.username, password: auth.password }
        }).pipe(
          Effect.mapError((error) =>
            error instanceof ApiError ? error : toApiError(error, "named"),
          ),
        ),
    }
  }),
)
