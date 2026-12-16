import { Agent, AgentLaunch, AgentName } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Step 5: agent (slice 4, docs/slice4-agents.md). Agents are device data: no project.
export const AgentRpcs = RpcGroup.make(
  Rpc.make("agent.add", {
    /** No `launch`: the preset of the name (`claude`, `codex`). */
    payload: { name: AgentName, launch: Schema.optionalKey(AgentLaunch) },
    success: Agent,
    error: ApiError,
  }),
  Rpc.make("agent.list", { success: Schema.Array(Agent), error: ApiError }),
  Rpc.make("agent.remove", { payload: { name: AgentName }, success: Schema.Void, error: ApiError }),
)
