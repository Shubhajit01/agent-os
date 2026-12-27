import { AgentUpdate, ProjectId, TaskId } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 6b: the attempts of a task. `task.list` is in PlanningRpcs (slice 6a).
export const RunLogLine = Schema.Struct({
  at: Schema.DateTimeUtcFromString,
  kind: Schema.String,
  text: Schema.String,
  /** What the agent did, as data for the GUI. Not set by older daemons. */
  update: Schema.optionalKey(AgentUpdate),
})

export const TaskRpcs = RpcGroup.make(
  Rpc.make("task.logs", {
    /** No `attempt`: the last one. The stream ends when the attempt ends. */
    payload: { project: ProjectId, task: TaskId, attempt: Schema.optionalKey(Schema.Int) },
    success: RunLogLine,
    error: ApiError,
    stream: true,
  }),
  /** The user tries a failed task again. `TaskCannotBeRetried` says why, in words for the user. */
  Rpc.make("task.retry", {
    payload: { project: ProjectId, task: TaskId },
    error: ApiError,
  }),
  /**
   * For `agent-os git-credential`, the git credential helper of a task's work tree. Answers only
   * while this device holds the claim of the task (`ClaimLost` after). The token is the forge's
   * and goes only to git's stdin.
   */
  Rpc.make("task.gitCredential", {
    payload: { project: ProjectId, task: TaskId, host: Schema.String },
    success: Schema.Struct({
      username: Schema.String,
      password: Schema.RedactedFromValue(Schema.String),
    }),
    error: ApiError,
  }),
)
