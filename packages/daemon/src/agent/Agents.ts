import type {
  Agent,
  AgentLaunch,
  AgentModelOffer,
  AgentModelSettings,
  AgentName,
  PlanLimits,
  SavedAgentFacts,
} from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { StateError } from "../state/index.ts"
import type {
  AgentAlreadyExists,
  AgentAuthRequired,
  AgentNotFound,
  AgentProtocolError,
  AgentStartError,
  AgentUsageLimitReached,
} from "./Errors.ts"

/**
 * Coding agents on this device. Journey step 5 (`agent-os agent add claude`, `agent list`,
 * `agent remove`). Use case over `AgentRuntime`, `IdGenerator` and the `agents` table of
 * `~/.agent-os/agent-os.sqlite` (Layer: `AgentsSqlite`). Flows: docs/agents.md.
 */
export class Agents extends Context.Service<
  Agents,
  {
    /**
     * Name taken: `AgentAlreadyExists`. No `launch`: the preset of the name (`AGENT_PRESETS`),
     * else `AgentStartError`. Then `AgentRuntime.handshake` (the adapter starts, answers ACP
     * `initialize`, and stops). Only after a good handshake: one insert. The first agent is the
     * default. On any failure nothing is written.
     */
    readonly add: (input: {
      readonly name: AgentName
      readonly launch: AgentLaunch | undefined
    }) => Effect.Effect<
      Agent,
      AgentAlreadyExists | AgentStartError | AgentProtocolError | StateError
    >
    /** Every agent, oldest first. */
    readonly list: Effect.Effect<ReadonlyArray<Agent>, StateError>
    readonly get: (name: AgentName) => Effect.Effect<Agent, AgentNotFound | StateError>
    /** The agent with `isDefault`. None: `AgentNotFound` with agent `default`. */
    readonly default: Effect.Effect<Agent, AgentNotFound | StateError>
    /**
     * Deletes the row. When it was the default, the oldest agent left becomes the default,
     * in the same transaction. Nothing else changes: the adapter stays installed.
     */
    readonly remove: (name: AgentName) => Effect.Effect<void, AgentNotFound | StateError>
    /**
     * Saves which model and highest effort the user wants for the agent. Not checked against what
     * the agent offers: the GUI offers only those values, and at a session a value that the agent
     * no longer offers leaves the agent's own (docs/plans/model-routing.md).
     */
    readonly changeModelSettings: (
      name: AgentName,
      settings: AgentModelSettings,
    ) => Effect.Effect<Agent, AgentNotFound | StateError>
    /**
     * What the agent offers now, for the model and effort selects in Settings. Opens a session in
     * the Agent OS home folder (no prompt, so it costs nothing; nothing is written in a clone),
     * then stops the agent, in the same way that `add` uses `handshake`. The answer is saved
     * only for `savedFacts`: the agent's list can change at any time, so this asks each time.
     */
    readonly modelOffer: (
      name: AgentName,
    ) => Effect.Effect<
      AgentModelOffer,
      | AgentNotFound
      | AgentStartError
      | AgentProtocolError
      | AgentAuthRequired
      | AgentUsageLimitReached
      | StateError
    >
    /**
     * How much of the user's plan is used now, from the agent, in the same way as `modelOffer`.
     * Empty: the agent has no limit (an API key), or cannot tell now.
     */
    readonly planLimits: (
      name: AgentName,
    ) => Effect.Effect<
      PlanLimits,
      | AgentNotFound
      | AgentStartError
      | AgentProtocolError
      | AgentAuthRequired
      | AgentUsageLimitReached
      | StateError
    >
    /** The last answers of `modelOffer` and `planLimits`, with no start of the agent. */
    readonly savedFacts: (
      name: AgentName,
    ) => Effect.Effect<SavedAgentFacts, AgentNotFound | StateError>
  }
>()("@agent-os/daemon/agent/Agents") {}
