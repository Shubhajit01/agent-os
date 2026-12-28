import {
  PlanningProgress,
  ProjectId,
  Requirement,
  RequirementId,
  Task,
  TaskInList,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 6a: a locked requirement becomes a task DAG (docs/planning.md).

export const PlanningRpcs = RpcGroup.make(
  /**
   * `agent-os req plan <id>`: an agent plans the locked requirement; the tasks are stored and
   * the requirement becomes `planned`. One agent turn: the answer comes at the end. The plan goes
   * on in the daemon when the caller leaves, and `requirement.planningProgress` shows it.
   */
  Rpc.make("requirement.plan", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: Schema.Array(Task),
    error: ApiError,
  }),
  /**
   * The last plan of each requirement that this daemon planned: it runs, it is done, or it failed
   * and why. `daemon.watch` sends each change of it (`PlanningProgressChanged`).
   */
  Rpc.make("requirement.planningProgress", {
    payload: { project: ProjectId },
    success: Schema.Array(PlanningProgress),
    error: ApiError,
  }),
  /**
   * The user approves the plan of a requirement that is `waiting_for_approval` (Careful, in the
   * GUI's requirement panel). Its tasks can start. Returns the requirement.
   */
  Rpc.make("requirement.approvePlan", {
    payload: { project: ProjectId, requirement: RequirementId },
    success: Requirement,
    error: ApiError,
  }),
  /** `agent-os tasks`: every task of the project, oldest first, without its instructions. */
  Rpc.make("task.list", {
    payload: { project: ProjectId },
    success: Schema.Array(TaskInList),
    error: ApiError,
  }),
)
