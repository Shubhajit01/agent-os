import type { AgentHandshake, AgentLaunch, AgentUpdate } from "@agent-os/domain"
import { Context, type Effect, Schema, type Scope, type Stream } from "effect"
import type { AgentAuthRequired, AgentProtocolError, AgentStartError } from "./Errors.ts"

/** An agent asks to run a tool (ACP `session/request_permission`). */
export const PermissionRequest = Schema.Struct({
  /** ACP `ToolKind`: `read`, `edit`, `delete`, `move`, `search`, `execute`, `fetch`, ... */
  toolKind: Schema.String,
  title: Schema.String,
})
export type PermissionRequest = typeof PermissionRequest.Type

/** The Core's answer. The adapter picks the agent's `allow_once` or `reject_once` option. */
export const PermissionDecision = Schema.Literals(["allow", "deny"])
export type PermissionDecision = typeof PermissionDecision.Type

/** Who uses the session decides: the compile step allows reads only; a task run (slice 6) more. */
export type PermissionPolicy = (request: PermissionRequest) => Effect.Effect<PermissionDecision>

export interface AgentSession {
  readonly sessionId: string
  /**
   * Sends one prompt (ACP `session/prompt`). The stream has the turn's updates and ends with
   * `TurnEnded`. Interrupting the stream sends `session/cancel`. One turn at a time.
   */
  readonly prompt: (text: string) => Stream.Stream<AgentUpdate, AgentProtocolError>
}

/**
 * Port to coding agents over ACP 1. Live Layer: `AgentRuntimeAcp` (`@agentclientprotocol/sdk`,
 * the adapter as a child process, ndjson over stdio). Test Layer: a scripted fake agent.
 *
 * The child gets the daemon's environment (the agent uses the user's own login) and no secret
 * from Agent OS. Agent OS offers no ACP client capability (no `fs`, no `terminal`): the agent
 * reads and writes files itself, in `cwd`. Every tool call it wants to run comes to
 * `permissions`.
 */
export class AgentRuntime extends Context.Service<
  AgentRuntime,
  {
    /**
     * Starts the adapter, sends `initialize` (ACP 1), stops it. Time limit 30 s (a first
     * `npx` run is slow). An answer with another protocol version: `AgentProtocolError`.
     */
    readonly handshake: (
      launch: AgentLaunch,
    ) => Effect.Effect<AgentHandshake, AgentStartError | AgentProtocolError>
    /**
     * Starts the adapter, `initialize`, then `session/new` in `cwd` (absolute, no MCP servers).
     * The adapter process lives as long as the scope; closing the scope stops it.
     */
    readonly open: (input: {
      readonly launch: AgentLaunch
      readonly cwd: string
      readonly permissions: PermissionPolicy
    }) => Effect.Effect<
      AgentSession,
      AgentStartError | AgentProtocolError | AgentAuthRequired,
      Scope.Scope
    >
  }
>()("@agent-os/daemon/agent/AgentRuntime") {}
