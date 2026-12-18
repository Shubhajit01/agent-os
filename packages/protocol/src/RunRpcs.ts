import { DeviceSettings, ProjectId, RunStatus, SettingKey, TaskId } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 6b: run tasks (docs/plans/task-execution.md). Ready tasks start with no command from the
// user; these RPCs only show and stop runs, change settings, and serve the agent's git push.

export const RunRpcs = RpcGroup.make(
  /** `agent-os run status`. */
  Rpc.make("run.status", {
    payload: { project: ProjectId },
    success: RunStatus,
    error: ApiError,
  }),
  /** `agent-os run pause`: a safety stop. Attempts in flight stop; their tasks are released. */
  Rpc.make("run.pause", {
    payload: { project: ProjectId },
    success: RunStatus,
    error: ApiError,
  }),
  /** `agent-os run resume`. */
  Rpc.make("run.resume", {
    payload: { project: ProjectId },
    success: RunStatus,
    error: ApiError,
  }),
  /**
   * For `agent-os git-credential`, the git credential helper of a task's work tree. Answers only
   * while this device holds the claim of the task (`ClaimLost` after). The token is the forge's
   * and goes only to git's stdin.
   */
  Rpc.make("run.gitCredential", {
    payload: { project: ProjectId, task: TaskId, host: Schema.String },
    success: Schema.Struct({
      username: Schema.String,
      password: Schema.RedactedFromValue(Schema.String),
    }),
    error: ApiError,
  }),
  /** `agent-os config`. */
  Rpc.make("config.get", {
    payload: {},
    success: DeviceSettings,
    error: ApiError,
  }),
  /** `agent-os config set <key> <value>`: `InvalidSetting` when the value does not decode. */
  Rpc.make("config.set", {
    payload: { key: SettingKey, value: Schema.String },
    success: DeviceSettings,
    error: ApiError,
  }),
)
