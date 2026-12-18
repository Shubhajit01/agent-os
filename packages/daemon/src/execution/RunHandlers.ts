import { type AgentUpdate, ClaimedTaskStatus, ClaimLost, ProjectNotFound } from "@agent-os/domain"
import { ApiError, RunRpcs, type TaggedFailure, TaskRpcs, toApiError } from "@agent-os/protocol"
import { Effect, Schema, Stream } from "effect"
import { RunLog, type RunLogEntry } from "../agent/index.ts"
import { DeviceIdentity } from "../device/index.ts"
import { ForgeApi } from "../forge/index.ts"
import { ProjectRegistry } from "../project/index.ts"
import { Settings } from "../settings/index.ts"
import { ProjectStateStore } from "../state/index.ts"
import { Scheduler } from "./Scheduler.ts"

const toRunApiError = (e: TaggedFailure) => toApiError(e, "named")

const isClaimed = Schema.is(ClaimedTaskStatus)

/** One run log entry as a line for `agent-os logs`: its kind and its text. */
export const logLine = (entry: RunLogEntry) => ({
  at: entry.at,
  kind: entry.update._tag,
  text: updateText(entry.update),
})

const updateText = (u: AgentUpdate): string => {
  switch (u._tag) {
    case "Message":
    case "Thought":
      return u.text
    case "ToolCall":
      return `${u.status} ${u.kind}: ${u.title}`
    case "Plan":
      return u.entries.join("; ")
    case "TurnEnded":
      return u.stopReason
  }
}

/**
 * Handlers for `RunRpcs` (docs/plans/task-execution.md). Transport-free.
 * `run.gitCredential` answers only for a task that this device holds a claim on, and only for
 * the host of the project's forge: the helper of a work tree gets the forge token for one git
 * call while the attempt runs, and never after.
 */
export const RunHandlersLive = RunRpcs.toLayer(
  Effect.gen(function* () {
    const scheduler = yield* Scheduler
    const settings = yield* Settings
    const store = yield* ProjectStateStore
    const forge = yield* ForgeApi
    const registry = yield* ProjectRegistry
    const device = (yield* DeviceIdentity).deviceId

    return {
      "run.status": ({ project }) => scheduler.status(project),
      "run.pause": ({ project }) => scheduler.pause(project, "paused by the user"),
      "run.resume": ({ project }) => scheduler.resume(project),
      "run.gitCredential": ({ project, task, host }) =>
        Effect.gen(function* () {
          const t = yield* store.task(project, task)
          if (t.claimedBy !== device || !isClaimed(t.status)) return yield* new ClaimLost({ task })
          const record = (yield* registry.list).find((p) => p.record.id === project)?.record
          if (record === undefined) return yield* new ProjectNotFound({ project })
          if (new URL(record.forge.url).host !== host) {
            return yield* new ApiError({
              code: "NotTheForge",
              message: `${host} is not the forge of this project`,
            })
          }
          const auth = yield* forge.gitAuth
          return { username: auth.username, password: auth.password }
        }).pipe(Effect.mapError((e) => (e instanceof ApiError ? e : toRunApiError(e)))),
      "config.get": () => settings.get.pipe(Effect.mapError(toRunApiError)),
      "config.set": ({ key, value }) =>
        settings.set(key, value).pipe(Effect.mapError(toRunApiError)),
    }
  }),
)

/** `task.logs`: the attempt's run log (the last attempt by default), live until it ends. */
export const TaskLogHandlersLive = TaskRpcs.toLayer(
  Effect.gen(function* () {
    const runLog = yield* RunLog
    return {
      "task.logs": ({ project, task, attempt }) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const n = attempt ?? (yield* runLog.attempts(project, task)).at(-1)
            return n === undefined
              ? Stream.empty
              : runLog.follow(project, task, n).pipe(Stream.map(logLine))
          }),
        ),
    }
  }),
)
