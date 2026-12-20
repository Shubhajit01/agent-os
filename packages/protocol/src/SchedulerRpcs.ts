import { ProjectId, SchedulerStatus } from "@agent-os/domain"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 6b: the scheduler (docs/plans/task-execution.md). Ready tasks start with no command from
// the user; these RPCs only show, pause and resume the scheduler of a project.

export const SchedulerRpcs = RpcGroup.make(
  /** `agent-os scheduler status`. */
  Rpc.make("scheduler.status", {
    payload: { project: ProjectId },
    success: SchedulerStatus,
    error: ApiError,
  }),
  /** `agent-os scheduler pause`: a safety stop. Attempts in flight stop; their tasks are released. */
  Rpc.make("scheduler.pause", {
    payload: { project: ProjectId },
    success: SchedulerStatus,
    error: ApiError,
  }),
  /** `agent-os scheduler resume`. */
  Rpc.make("scheduler.resume", {
    payload: { project: ProjectId },
    success: SchedulerStatus,
    error: ApiError,
  }),
)
