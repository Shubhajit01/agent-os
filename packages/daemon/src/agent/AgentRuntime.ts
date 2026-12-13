import { Context, type Effect, type Scope, type Stream } from "effect"
import type { AgentConfig } from "./Agents.ts"
import type { AgentProtocolError, AgentStartError } from "./Errors.ts"

/** One update from the agent, cut down from ACP `session/update`. High volume, stays local (ADR-8). */
export type AgentUpdate =
  | { readonly _tag: "Message"; readonly text: string }
  | { readonly _tag: "Thought"; readonly text: string }
  | {
      readonly _tag: "ToolCall"
      readonly id: string
      readonly kind: string
      readonly title: string
    }
  | { readonly _tag: "ToolResult"; readonly id: string; readonly status: "completed" | "failed" }
  | { readonly _tag: "Plan"; readonly entries: ReadonlyArray<string> }

export type StopReason = "end_turn" | "max_tokens" | "refusal" | "cancelled" | "error"

/** How the Core answers an agent's permission request. */
export type PermissionPolicy = (request: {
  readonly toolKind: string
  readonly title: string
}) => Effect.Effect<"allow" | "deny">

export interface AgentSession {
  readonly sessionId: string
  /** Sends one prompt; the stream ends with the turn. */
  readonly prompt: (text: string) => Stream.Stream<AgentUpdate, AgentProtocolError>
  readonly stopReason: Effect.Effect<StopReason>
  readonly cancel: Effect.Effect<void>
}

/**
 * Port to coding agents. Adapters: fake agent (simulation), ACP over stdio
 * (`@agentclientprotocol/sdk`). The agent process lives as long as the scope.
 */
export class AgentRuntime extends Context.Service<
  AgentRuntime,
  {
    readonly handshake: (
      agent: Pick<AgentConfig, "command" | "args">,
    ) => Effect.Effect<{ readonly protocolVersion: number }, AgentStartError | AgentProtocolError>
    readonly open: (input: {
      readonly agent: AgentConfig
      readonly cwd: string
      readonly permissions: PermissionPolicy
    }) => Effect.Effect<AgentSession, AgentStartError | AgentProtocolError, Scope.Scope>
  }
>()("@agent-os/daemon/agent/AgentRuntime") {}
