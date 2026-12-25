import {
  AutonomyLevel,
  PermissionAnswer,
  PermissionOverview,
  PermissionRequestId,
  PermissionRuleId,
  ProjectId,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// What agents may do in a project: the Permissions screen of the GUI
// (docs/plans/local-gui.md, "Permissions (PR 8)").
// Handlers: the `permission` feature (`PermissionHandlers`).

export const PermissionRpcs = RpcGroup.make(
  /** The project's autonomy level, the tool calls that wait for the user, and the rules. */
  Rpc.make("permission.overview", {
    payload: { project: ProjectId },
    success: PermissionOverview,
    error: ApiError,
  }),
  /**
   * Answers a waiting request; the agent goes on at once. `AllowForTask`, `AllowAlways` and
   * `DenyAlways` also save a rule. Not waiting any more: `PermissionRequestNotWaiting`.
   */
  Rpc.make("permission.answer", {
    payload: { request: PermissionRequestId, answer: PermissionAnswer },
    success: Schema.Void,
    error: ApiError,
  }),
  /** Removes a rule. The next matching tool call is decided without it. */
  Rpc.make("permission.revoke", {
    payload: { rule: PermissionRuleId },
    success: Schema.Void,
    error: ApiError,
  }),
  /** Picks the project's level. It applies to the next tool call and the next merge. */
  Rpc.make("permission.setAutonomy", {
    payload: { project: ProjectId, autonomy: AutonomyLevel },
    success: Schema.Void,
    error: ApiError,
  }),
)
