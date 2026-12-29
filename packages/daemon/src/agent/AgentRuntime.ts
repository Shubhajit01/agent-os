import {
  type AgentAccess,
  type AgentHandshake,
  type AgentLaunch,
  type AgentModelOffer,
  type AgentSignInState,
  type AgentUpdate,
  AgentUsage,
  type ModelInUse,
  type PlanLimits,
  type RequestedToolCall,
  type SessionModelRequest,
  type ToolCallVerdict,
} from "@agent-os/domain"
import { Context, type Effect, Schema, type Scope, type Stream } from "effect"
import type { AgentTool } from "./AgentTool.ts"
import type {
  AgentAuthRequired,
  AgentProtocolError,
  AgentSignInFailed,
  AgentStartError,
  AgentUsageLimitReached,
} from "./Errors.ts"

/** One prompt turn's options. */
export interface PromptOptions {
  /**
   * A JSON Schema (object) for the final answer. `TurnEnded.result` is then JSON text that the
   * caller decodes with its own `effect/Schema` (the compile step, slice 5).
   */
  readonly outputSchema?: Readonly<Record<string, unknown>>
}

/** Agent OS's answer to one tool call, as the driver sends it on to the agent. */
export type ToolCallAnswer = Exclude<ToolCallVerdict, { readonly _tag: "AskTheUser" }>

/**
 * Answers the tool calls of one agent session (`Permissions.answererForAttempt`). A call that
 * waits for the user takes as long as the user takes; the agent waits for it.
 */
export type ToolCallAnswerer = (toolCall: RequestedToolCall) => Effect.Effect<ToolCallAnswer>

/**
 * Takes what an agent session has used so far, from its start, and the model that it runs with.
 * Each call replaces the one before.
 * From `Spending.recorderForNewRun`.
 */
export type UsageRecorder = (usageSoFar: AgentUsage, modelInUse: ModelInUse) => Effect.Effect<void>

/**
 * A session that a new agent process can continue. The conversation itself is in the agent's own
 * files.
 */
export const ResumableSession = Schema.Struct({
  sessionId: Schema.String,
  /**
   * The agent's running total for the session. After a resume the agent counts on from it, so the
   * driver subtracts it: each run is saved with only what it used itself.
   */
  runningTotal: AgentUsage,
})
export type ResumableSession = typeof ResumableSession.Type

export interface AgentSession {
  readonly sessionId: string
  /**
   * `Resumed`: the agent knows the conversation of `open`'s `resume`. `New`: it knows nothing yet,
   * also when it could not resume the session.
   */
  readonly conversation: "New" | "Resumed"
  /**
   * What a later `open` needs to continue the conversation as it is now. Absent: the agent
   * cannot resume. ACP: the capability `session.resume`.
   */
  readonly resumableSession?: Effect.Effect<ResumableSession>
  /**
   * The models and efforts that the agent offers in this session. Absent: the driver does not
   * read them yet, or the agent has no model option.
   */
  readonly modelOffer?: AgentModelOffer
  /**
   * Whether the agent can call the `tools` of `open`. ACP: the capability `mcpCapabilities.acp`.
   * Absent: `open` got no tools.
   */
  readonly toolSupport?: "CanCallTools" | "CannotCallTools"
  /** The model and effort that the session runs with, after `open` applied `model`. */
  readonly modelInUse?: ModelInUse
  /**
   * Asks the agent how much of the user's plan is used now. It sends no prompt, so it costs nothing.
   * ACP: `quota/status`. Absent: the agent cannot tell.
   */
  readonly planLimits?: Effect.Effect<
    PlanLimits,
    AgentStartError | AgentProtocolError | AgentAuthRequired | AgentUsageLimitReached
  >
  /**
   * How many tokens the last call to the model read. Absent or `undefined`: the agent does not
   * say. ACP: `usage_update.used`.
   */
  readonly tokensInContext?: Effect.Effect<number | undefined>
  /**
   * Sends one prompt. The stream has the turn's updates and ends with `TurnEnded`, which holds
   * the final answer in `result`. Interrupting the stream cancels the turn. One turn at a time;
   * the next turn of the same session keeps the conversation (a follow-up question).
   */
  readonly prompt: (
    text: string,
    options?: PromptOptions,
  ) => Stream.Stream<AgentUpdate, AgentProtocolError | AgentAuthRequired | AgentUsageLimitReached>
}

/**
 * The one port to coding agents. Each `AgentLaunch` case has a driver (docs/agents.md):
 * `Acp` (`AgentRuntimeAcp`, `@agentclientprotocol/sdk`), `ClaudeAgentSdk`
 * (`@anthropic-ai/claude-agent-sdk`) and `CodexSdk` (`@openai/codex-sdk`). The live Layer
 * `AgentRuntimeLive` sends each call to the driver of `launch._tag`. Rule: ACP when the agent
 * speaks ACP itself; else the vendor's official SDK.
 *
 * Every driver: the agent gets the daemon's environment (it uses the user's own login) and no
 * secret from Agent OS. It works on files itself, in `cwd`, inside `access`. A task attempt adds
 * `env`: git config that names a credential helper for the forge, never a token
 * (docs/execution.md, D4).
 */
export class AgentRuntime extends Context.Service<
  AgentRuntime,
  {
    /**
     * Checks that the agent starts and answers, then stops it. Time limit 30 s. ACP:
     * `initialize` (ACP 1). SDK drivers: the SDK starts its agent and reads its info.
     */
    readonly handshake: (
      launch: AgentLaunch,
    ) => Effect.Effect<AgentHandshake, AgentStartError | AgentProtocolError>
    /**
     * Starts the agent, asks whether the user is signed in, then stops it. It sends no prompt, so
     * it costs nothing. ACP: `auth/status`.
     */
    readonly signInState: (
      launch: AgentLaunch,
    ) => Effect.Effect<AgentSignInState, AgentStartError | AgentProtocolError>
    /**
     * Starts the agent's own sign-in, which opens the browser, and waits until the user is signed
     * in. `acpMethodId`: from the preset's `signIn`. No time limit: the caller sets it. An
     * interrupt stops the sign-in.
     */
    readonly signIn: (input: {
      readonly launch: AgentLaunch
      readonly acpMethodId: string
    }) => Effect.Effect<void, AgentStartError | AgentProtocolError | AgentSignInFailed>
    /**
     * Starts the agent and opens a session in `cwd` (absolute) with `access`. The agent lives
     * as long as the scope; closing the scope cancels a running turn and stops it. No login:
     * `AgentAuthRequired`, here or at the first prompt (the SDKs find out only then).
     */
    readonly open: (input: {
      readonly launch: AgentLaunch
      readonly cwd: string
      readonly access: AgentAccess
      /**
       * Called each time the agent reports usage, and once more when the session closes. A
       * session that ended no turn and used nothing gives no call.
       */
      readonly recordUsage: UsageRecorder
      /** Added to the daemon's environment for the agent process. */
      readonly env?: Readonly<Record<string, string>>
      /**
       * Answers each tool call the agent asks for. None: `answerFromAccessAlone` (the ACP
       * driver), which is `decideToolCall` with `access`, no rules, and `Denied` where it says
       * `AskTheUser`.
       */
      readonly answerToolCall?: ToolCallAnswerer
      /**
       * The model and effort for this session (`sessionModelRequestFor`). The driver picks from
       * what the agent offers (ACP: the `model` and `thought_level` session config options):
       * a tier through the preset's `modelTiers`, and never an effort above `effortLimit`. A
       * value that the agent does not offer leaves the agent's own. Absent: as
       * `AgentsOwnChoice` with `NoLimit`.
       */
      readonly model?: SessionModelRequest
      /**
       * Continue this session. An agent that no longer has it starts a new one: look at
       * `AgentSession.conversation` before the first prompt.
       */
      readonly resume?: ResumableSession
      /**
       * Tools of Agent OS that the agent can call in this session. The driver allows each call to
       * them without `answerToolCall`: a tool decides itself what it refuses. ACP: an MCP server
       * inside the ACP connection, so no port and no token. An agent that cannot call them starts
       * without them: look at `AgentSession.toolSupport`.
       */
      readonly tools?: ReadonlyArray<AgentTool>
    }) => Effect.Effect<
      AgentSession,
      AgentStartError | AgentProtocolError | AgentAuthRequired | AgentUsageLimitReached,
      Scope.Scope
    >
  }
>()("@agent-os/daemon/agent/AgentRuntime") {}
