import { ProjectId, RequirementId, Task } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 6a: a locked requirement becomes a task DAG (docs/slice6-planning.md).

export const PlanningRpcs = RpcGroup.make(
  /**
   * `agent-os req plan <id>`: an agent plans the locked requirement; the tasks are stored and
   * the requirement becomes `planned`. One agent turn: the answer comes at the end.
   */
  Rpc.make("requirement.plan", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: Schema.Array(Task),
    error: ApiError,
  }),
  /** `agent-os tasks`: every task of the project, oldest first. */
  Rpc.make("task.list", {
    payload: { project: ProjectId },
    success: Schema.Array(Task),
    error: ApiError,
  }),
)
