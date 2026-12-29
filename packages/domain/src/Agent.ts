import { Schema } from "effect"
import { AgentId } from "./Ids.ts"
import { AgentModelSettings, type ModelTierTargets } from "./ModelRouting.ts"

/**
 * Coding agents on this device (journey step 5, slice 4). Agent OS has one interface to every
 * agent (`AgentRuntime` in the daemon) and one driver per way to reach an agent. Rule (owner,
 * 2026-12-16): ACP when the agent speaks ACP itself; else the vendor's official SDK.
 * Docs: docs/agents.md.
 */

/** The name the user gives an agent, such as `claude`: lower case, digits and `-`. */
export const AgentName = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,31}$/)).pipe(
  Schema.brand("AgentName"),
)
export type AgentName = typeof AgentName.Type

/**
 * How to reach an agent: the driver and what it needs.
 * - `Acp`: a program that speaks ACP over stdio, on the PATH (or an absolute path).
 * - `ClaudeAgentSdk`: Claude Code through `@anthropic-ai/claude-agent-sdk`.
 * - `CodexSdk`: Codex through `@openai/codex-sdk`.
 * The SDK drivers need nothing more: each SDK ships its agent, and the agent uses the user's
 * own login.
 */
export const AgentLaunch = Schema.TaggedUnion({
  Acp: { command: Schema.NonEmptyString, args: Schema.Array(Schema.String) },
  ClaudeAgentSdk: {},
  CodexSdk: {},
})
export type AgentLaunch = typeof AgentLaunch.Type

/** A short name of the launch for messages: the ACP command, or the SDK driver. */
export const launchName = (launch: AgentLaunch): string => {
  switch (launch._tag) {
    case "Acp":
      return launch.command
    case "ClaudeAgentSdk":
      return "claude-agent-sdk"
    case "CodexSdk":
      return "codex-sdk"
  }
}

/** How an ACP agent is kept from changing anything in a `read-only` session. */
export interface ReadOnlySessionOfAgent {
  /**
   * The permission mode in which the agent asks before each change. An agent that starts in
   * another mode can decide without asking.
   */
  readonly modeThatAsks: string
}

/** The `_meta` of the session's start, for each access: options of the agent itself. */
export type SessionMetaOfAgent = Readonly<Record<AgentAccess, Readonly<Record<string, unknown>>>>

/** With a title, Claude Code does not ask a model for one at each start and resume. */
const CLAUDE_CODE_SESSION_TITLE = "Agent OS"

/**
 * Tools that a task does not need. Each call to the model pays for their definitions, and an agent
 * that starts more agents pays for each of them. The other tools stay, also the user's own skills
 * and MCP servers.
 */
const CLAUDE_CODE_TOOLS_NOT_FOR_TASKS = [
  "Agent",
  "ListAgents",
  "ReportFindings",
  "ScheduleWakeup",
  "Workflow",
]

const claudeCodeSessionMeta: SessionMetaOfAgent = {
  /**
   * Only tools that read, and none of the user's MCP servers: the user's own allow rules let other
   * tools run without asking.
   */
  "read-only": {
    claudeCode: {
      options: {
        title: CLAUDE_CODE_SESSION_TITLE,
        tools: ["Read", "Grep", "Glob"],
        strictMcpConfig: true,
      },
    },
  },
  "workspace-write": {
    claudeCode: {
      options: {
        title: CLAUDE_CODE_SESSION_TITLE,
        disallowedTools: CLAUDE_CODE_TOOLS_NOT_FOR_TASKS,
      },
    },
  },
}

/**
 * Known agents: `agent-os agent add <name>` with no `--command` uses the launch of the name.
 * For an ACP adapter, `npmPackage` is what the user installs, or what Agent OS installs after a yes.
 * `signIn`: Agent OS never signs in for the user, because a vendor does not let another app offer
 * its login. It shows `command` for the user's terminal, and `installPage` when the user does not
 * have the program of that command (an adapter alone does not put it on the PATH).
 * `modelTiers`: the model and effort of each tier for `Auto` (docs/plans/model-routing.md). An agent
 * without it runs its own model in `Auto`.
 * `readOnlySession`: the mode that stops the agent from changing anything in a `read-only` session.
 * `sessionMeta`: what the agent's session gets at its start, to be safe and to cost less.
 */
export const AGENT_PRESETS: Readonly<
  Record<
    string,
    {
      readonly displayName: string
      readonly launch: AgentLaunch
      readonly npmPackage?: string
      readonly signIn: { readonly command: string; readonly installPage: string }
      readonly modelTiers?: ModelTierTargets
      readonly readOnlySession: ReadOnlySessionOfAgent
      readonly sessionMeta?: SessionMetaOfAgent
    }
  >
> = {
  claude: {
    displayName: "Claude Code",
    launch: { _tag: "Acp", command: "claude-agent-acp", args: [] },
    npmPackage: "@agentclientprotocol/claude-agent-acp",
    signIn: {
      command: "claude auth login",
      installPage: "https://code.claude.com/docs/en/setup",
    },
    modelTiers: {
      best: { modelNameHas: "opus", effort: "high" },
      everyday: { modelNameHas: "sonnet", effort: "medium" },
      light: { modelNameHas: "haiku", effort: "low" },
    },
    readOnlySession: { modeThatAsks: "default" },
    sessionMeta: claudeCodeSessionMeta,
  },
  codex: {
    displayName: "Codex",
    launch: { _tag: "Acp", command: "codex-acp", args: [] },
    npmPackage: "@agentclientprotocol/codex-acp",
    signIn: { command: "codex login", installPage: "https://developers.openai.com/codex/cli/" },
    modelTiers: {
      best: { effort: "high" },
      everyday: { effort: "medium" },
      light: { modelNameHas: "mini", effort: "low" },
    },
    readOnlySession: { modeThatAsks: "read-only" },
  },
}

/** The name people know an agent by, such as "Claude Code" for `claude`; else its own name. */
export const agentDisplayName = (name: string): string => AGENT_PRESETS[name]?.displayName ?? name

/**
 * What an agent may do in its working folder during a session. Each driver maps it to the
 * agent's own controls (docs/agents.md, "The interface"). No network for the agent's tools in
 * either level.
 * - `read-only`: read and search files (the compile step).
 * - `workspace-write`: also edit files and run commands in the working folder (a task run).
 */
export const AgentAccess = Schema.Literals(["read-only", "workspace-write"])
export type AgentAccess = typeof AgentAccess.Type

/**
 * What the agent says about the user's login. `CannotTell`: it has no such answer, as with an
 * agent that needs no login or an older adapter.
 */
export const AgentSignInState = Schema.Literals(["SignedIn", "SignedOut", "CannotTell"])
export type AgentSignInState = typeof AgentSignInState.Type

/** What the agent says about itself when Agent OS checks it (`AgentRuntime.handshake`). */
export const AgentHandshake = Schema.Struct({
  /** ACP only: the ACP version both sides agreed on. Agent OS speaks ACP 1. */
  protocolVersion: Schema.optionalKey(Schema.Int),
  /** The program that answered (ACP `agentInfo`, or the SDK) and its version. */
  adapterName: Schema.optionalKey(Schema.String),
  adapterVersion: Schema.optionalKey(Schema.String),
})
export type AgentHandshake = typeof AgentHandshake.Type

/**
 * A row of the `agents` table of `~/.agent-os/agent-os.sqlite`: an agent that passed the
 * handshake. Device data, not project data. No secret: the agent uses the user's own login.
 */
export const Agent = Schema.Struct({
  id: AgentId,
  name: AgentName,
  launch: AgentLaunch,
  ...AgentHandshake.fields,
  addedAt: Schema.DateTimeUtcFromString,
  /** The agent the Core uses when a task names none. Exactly one agent has it, if any exist. */
  isDefault: Schema.Boolean,
  /** Which model and highest effort the user wants for this agent (docs/plans/model-routing.md). */
  modelSettings: AgentModelSettings,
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
 * One update from the agent during a prompt turn, the same for every driver (from ACP
 * `session/update`, Claude Agent SDK messages, or Codex thread events).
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
  /**
   * The last update of a turn. `result`: the agent's final answer as text; with an
   * `outputSchema`, JSON that the caller decodes with its own schema.
   */
  TurnEnded: { stopReason: StopReason, result: Schema.optionalKey(Schema.String) },
})
export type AgentUpdate = typeof AgentUpdate.Type
