import type {
  AutonomyLevel,
  PermissionAnswer,
  PermissionOverview,
  PermissionRequestId,
  PermissionRequestNotWaiting,
  PermissionRuleId,
  PermissionRuleNotFound,
  ProjectId,
  ProjectNotFound,
  TaskId,
} from "@agent-os/domain"
import { Context, type Effect, type Scope } from "effect"
import type { ToolCallAnswerer } from "../agent/index.ts"
import type { StateError } from "../state/index.ts"

/**
 * What agents may do in each project (docs/permissions.md): the
 * autonomy level, the rules the user gave, and the tool calls that wait for the user. Each tool
 * call is decided by `decideToolCall` (domain); only `AskTheUser` makes a waiting request.
 *
 * Waiting requests live in daemon memory: an attempt that stops (also at a restart) ends its
 * requests, since no agent waits for them any more. Rules and levels are rows in the state
 * database. Each change of the waiting requests publishes `PermissionRequestsChanged`; each
 * change of the rules or the level publishes `PermissionSettingsChanged`.
 */
export class Permissions extends Context.Service<
  Permissions,
  {
    /**
     * The answerer for one task attempt (`access` `workspace-write`). Closing the scope ends the
     * attempt's waiting requests: each one answers `Denied` to the agent.
     */
    readonly answererForAttempt: (attempt: {
      readonly project: ProjectId
      readonly task: TaskId
      readonly attempt: number
    }) => Effect.Effect<ToolCallAnswerer, never, Scope.Scope>
    readonly overview: (
      project: ProjectId,
    ) => Effect.Effect<PermissionOverview, ProjectNotFound | StateError>
    /** Sends the answer to the waiting agent, and saves a rule for `...ForTask` and `...Always`. */
    readonly answer: (
      request: PermissionRequestId,
      answer: PermissionAnswer,
    ) => Effect.Effect<void, PermissionRequestNotWaiting | StateError>
    readonly revoke: (
      rule: PermissionRuleId,
    ) => Effect.Effect<void, PermissionRuleNotFound | StateError>
    readonly autonomyOf: (
      project: ProjectId,
    ) => Effect.Effect<AutonomyLevel, ProjectNotFound | StateError>
    readonly setAutonomy: (
      project: ProjectId,
      autonomy: AutonomyLevel,
    ) => Effect.Effect<void, ProjectNotFound | StateError>
  }
>()("@agent-os/daemon/permission/Permissions") {}
