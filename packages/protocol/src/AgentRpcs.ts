import {
  Agent,
  AgentLaunch,
  AgentModelOffer,
  AgentModelSettings,
  AgentName,
  PlanLimits,
  SavedAgentFacts,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Step 5: agent (slice 4, docs/agents.md). Agents are device data: no project.
export const AgentRpcs = RpcGroup.make(
  Rpc.make("agent.add", {
    /**
     * No `launch`: the preset of the name (`claude`, `codex`). A preset whose ACP adapter is not
     * installed fails with code `AdapterNotInstalled`, unless `installAdapter`: the user agreed
     * that Agent OS installs it first (in its home folder, no admin rights).
     */
    payload: {
      name: AgentName,
      launch: Schema.optionalKey(AgentLaunch),
      installAdapter: Schema.optionalKey(Schema.Boolean),
    },
    success: Agent,
    error: ApiError,
  }),
  Rpc.make("agent.list", { success: Schema.Array(Agent), error: ApiError }),
  Rpc.make("agent.remove", { payload: { name: AgentName }, success: Schema.Void, error: ApiError }),
  /** The models and efforts that the agent offers now (it starts the agent; no prompt). */
  Rpc.make("agent.modelOffer", {
    payload: { name: AgentName },
    success: AgentModelOffer,
    error: ApiError,
  }),
  /** How much of the user's plan is used now (it starts the agent; no prompt). Empty: the agent gave none. */
  Rpc.make("agent.planLimits", {
    payload: { name: AgentName },
    success: PlanLimits,
    error: ApiError,
  }),
  /** The last answers of `agent.modelOffer` and `agent.planLimits`. It starts no agent. */
  Rpc.make("agent.savedFacts", {
    payload: { name: AgentName },
    success: SavedAgentFacts,
    error: ApiError,
  }),
  /** Saves which model and highest effort the user wants for the agent. */
  Rpc.make("agent.changeModelSettings", {
    payload: { name: AgentName, modelSettings: AgentModelSettings },
    success: Agent,
    error: ApiError,
  }),
)
