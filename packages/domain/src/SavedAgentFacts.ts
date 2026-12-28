import { Schema } from "effect"
import { AgentModelOffer } from "./ModelRouting.ts"
import { PlanLimits } from "./PlanLimits.ts"

/**
 * What an agent said the last time that the daemon asked it (`agent.modelOffer`,
 * `agent.planLimits`), and when. A screen shows it while the daemon asks the agent again, which
 * takes a few seconds. A key is absent until the agent answered once.
 */
export const SavedAgentFacts = Schema.Struct({
  modelOffer: Schema.optionalKey(
    Schema.Struct({ offer: AgentModelOffer, savedAt: Schema.DateTimeUtcFromString }),
  ),
  planLimits: Schema.optionalKey(
    Schema.Struct({ limits: PlanLimits, savedAt: Schema.DateTimeUtcFromString }),
  ),
})
export type SavedAgentFacts = typeof SavedAgentFacts.Type
