import { Schema } from "effect"
import { AgentId } from "./Ids.ts"

/**
 * Coding agents on this device (journey step 5, slice 4). Agent OS talks to each agent through
 * its ACP adapter: a program that speaks the Agent Client Protocol over stdio.
 * Plan: docs/slice4-agents.md.
 */

/** The name the user gives an agent, such as `claude`: lower case, digits and `-`. */
export const AgentName = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,31}$/)).pipe(
  Schema.brand("AgentName"),
)
export type AgentName = typeof AgentName.Type

/** How to start an ACP adapter: a program on the PATH (or an absolute path) and its arguments. */
export const AgentLaunch = Schema.Struct({
  command: Schema.NonEmptyString,
  args: Schema.Array(Schema.String),
})
export type AgentLaunch = typeof AgentLaunch.Type

/**
 * Known agents: `agent-os agent add <name>` with no `--command` uses the adapter of the name.
 * The user installs the adapter (`npm i -g <package>`); Agent OS does not install it.
 */
export const AGENT_PRESETS: Readonly<
  Record<string, { readonly launch: AgentLaunch; readonly npmPackage: string }>
> = {
  claude: {
    launch: { command: "claude-agent-acp", args: [] },
    npmPackage: "@agentclientprotocol/claude-agent-acp",
  },
  codex: {
    launch: { command: "codex-acp", args: [] },
    npmPackage: "@agentclientprotocol/codex-acp",
  },
}

/** What the adapter says about itself in the ACP `initialize` answer. */
export const AgentHandshake = Schema.Struct({
  /** The ACP version both sides agreed on. Agent OS speaks ACP 1. */
  protocolVersion: Schema.Int,
  /** `agentInfo.name` and `agentInfo.version`, when the adapter sends them. */
  adapterName: Schema.optionalKey(Schema.String),
  adapterVersion: Schema.optionalKey(Schema.String),
})
export type AgentHandshake = typeof AgentHandshake.Type

/**
 * A row of the `agents` table of `~/.agent-os/agent-os.sqlite`: an agent that passed the
 * handshake. Device data, not project data. No secret: the adapter uses the user's own login.
 */
export const Agent = Schema.Struct({
  id: AgentId,
  name: AgentName,
  ...AgentLaunch.fields,
  ...AgentHandshake.fields,
  addedAt: Schema.DateTimeUtcFromString,
  /** The agent the Core uses when a task names none. Exactly one agent has it, if any exist. */
  isDefault: Schema.Boolean,
})
export type Agent = typeof Agent.Type

/** Why the agent ended a turn (ACP `StopReason`). */
export const StopReason = Schema.Literals([
  "end_turn",
  "max_tokens",
  "max_turn_requests",
  "refusal",
  "cancelled",
])
export type StopReason = typeof StopReason.Type

/**
 * One update from the agent during a prompt turn, cut down from ACP `session/update`.
 * High volume: it goes to the run log (slice 6), not to the Core state. The last update of a
 * turn is always `TurnEnded`.
 */
export const AgentUpdate = Schema.TaggedUnion({
  /** Text the agent writes to the user (`agent_message_chunk`). */
  Message: { text: Schema.String },
  /** The agent's reasoning (`agent_thought_chunk`). */
  Thought: { text: Schema.String },
  /** A tool call started or changed (`tool_call`, `tool_call_update`). */
  ToolCall: {
    id: Schema.String,
    kind: Schema.String,
    title: Schema.String,
    status: Schema.Literals(["pending", "in_progress", "completed", "failed"]),
  },
  /** The agent's plan for the turn (`plan`). */
  Plan: { entries: Schema.Array(Schema.String) },
  TurnEnded: { stopReason: StopReason },
})
export type AgentUpdate = typeof AgentUpdate.Type
