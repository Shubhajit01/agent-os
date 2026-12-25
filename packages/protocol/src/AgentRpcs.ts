import { Agent, AgentLaunch, AgentName } from "@agent-os/domain"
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
)
