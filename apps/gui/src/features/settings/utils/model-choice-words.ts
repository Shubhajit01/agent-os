import type { AgentEffortLimit, AgentModelOffer } from "@agent-os/domain"
import {
  type ChoiceItem,
  noLimitItem,
  offeredEffortItem,
  offeredWithSavedValue,
} from "@/lib/effort-limit-choices.ts"

/** No limit, then each effort that the agent offers, from low to high. */
export const effortLimitItems = (input: {
  readonly offer: AgentModelOffer | undefined
  readonly saved: AgentEffortLimit
}): ReadonlyArray<ChoiceItem> => {
  const savedEffort = input.saved._tag === "UpTo" ? input.saved.effort : undefined
  return [
    noLimitItem("No limit"),
    ...offeredWithSavedValue(input.offer?.efforts ?? [], savedEffort).map((effort) =>
      offeredEffortItem(effort, effort.name),
    ),
  ]
}
