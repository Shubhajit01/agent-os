import type { AgentId } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { AgentNotFound, AgentProtocolError, AgentStartError } from "./Errors.ts"

export interface AgentConfig {
  readonly id: AgentId
  readonly name: string
  /** ACP adapter command, such as `claude-agent-acp` or `codex-acp`. */
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly protocolVersion: number | undefined
}

/**
 * Coding agents configured on this device. Journey step 5 (`agent-os agent add`):
 * store the config after a working ACP `initialize` handshake.
 */
export class Agents extends Context.Service<
  Agents,
  {
    readonly add: (input: {
      readonly name: string
      readonly command: string
      readonly args: ReadonlyArray<string>
    }) => Effect.Effect<AgentConfig, AgentStartError | AgentProtocolError>
    readonly get: (id: AgentId) => Effect.Effect<AgentConfig, AgentNotFound>
    readonly list: Effect.Effect<ReadonlyArray<AgentConfig>>
    /** The agent the Core uses when a task names none. */
    readonly default: Effect.Effect<AgentConfig, AgentNotFound>
  }
>()("@agent-os/daemon/agent/Agents") {}
