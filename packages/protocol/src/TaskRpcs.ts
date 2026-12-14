import { ProjectId, Task, TaskId } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Steps 8-9: plan, run, review
export const RunLogLine = Schema.Struct({
  at: Schema.DateTimeUtcFromString,
  kind: Schema.String,
  text: Schema.String,
})

export const TaskRpcs = RpcGroup.make(
  Rpc.make("task.list", { payload: { project: ProjectId }, success: Schema.Array(Task) }),
  Rpc.make("task.logs", {
    payload: { project: ProjectId, task: TaskId },
    success: RunLogLine,
    error: ApiError,
    stream: true,
  }),
)
