import { AgentId } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Step 5: agent
export const AgentSummary = Schema.Struct({
  id: AgentId,
  name: Schema.String,
  command: Schema.String,
  protocolVersion: Schema.optionalKey(Schema.Number),
})

export const AgentRpcs = RpcGroup.make(
  Rpc.make("agent.add", {
    payload: { name: Schema.String, command: Schema.String, args: Schema.Array(Schema.String) },
    success: AgentSummary,
    error: ApiError,
  }),
  Rpc.make("agent.list", { success: Schema.Array(AgentSummary) }),
)
