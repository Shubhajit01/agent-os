import { ProjectId, TaskId } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 6b: run tasks. `task.list` is in PlanningRpcs (slice 6a).
export const RunLogLine = Schema.Struct({
  at: Schema.DateTimeUtcFromString,
  kind: Schema.String,
  text: Schema.String,
})

export const TaskRpcs = RpcGroup.make(
  Rpc.make("task.logs", {
    /** No `attempt`: the last one. The stream ends when the attempt ends. */
    payload: { project: ProjectId, task: TaskId, attempt: Schema.optionalKey(Schema.Int) },
    success: RunLogLine,
    error: ApiError,
    stream: true,
  }),
)
