import type { AgentEffortLimit, AgentModelOffer, AgentOfferedValue } from "@agent-os/domain"
import {
  type ChoiceItem,
  effortLimitOfValue,
  effortLimitValue,
  noLimitItem,
  offeredEffortItem,
  offeredWithSavedValue,
} from "@/lib/effort-limit-choices.ts"

const AGENTS_LIMIT = "agents-limit"

/** The value of the effort select for the requirement's limit; none means the agent's limit. */
export const requirementEffortValue = (limit: AgentEffortLimit | undefined): string =>
  limit === undefined ? AGENTS_LIMIT : effortLimitValue(limit)

/** The limit to save for a value of the effort select; `undefined`: the agent's limit again. */
export const requirementEffortLimitOfValue = (value: string): AgentEffortLimit | undefined =>
  value === AGENTS_LIMIT ? undefined : effortLimitOfValue(value)

const agentLimitName = (agentLimit: AgentEffortLimit, efforts: ReadonlyArray<AgentOfferedValue>) =>
  agentLimit._tag === "NoLimit"
    ? "No limit"
    : (efforts.find((offered) => offered.value === agentLimit.effort)?.name ?? agentLimit.effort)

/**
 * The agent's limit from Settings first, then each effort that the agent offers from low to high,
 * then no limit. A saved effort that the agent no longer offers stays in the list.
 */
export const requirementEffortItems = (input: {
  readonly agentLimit: AgentEffortLimit
  readonly offer: AgentModelOffer | undefined
  readonly saved: AgentEffortLimit | undefined
}): ReadonlyArray<ChoiceItem> => {
  const offered = input.offer?.efforts ?? []
  const savedEffort = input.saved?._tag === "UpTo" ? input.saved.effort : undefined
  return [
    {
      value: AGENTS_LIMIT,
      label: `Effort as in Settings (${agentLimitName(input.agentLimit, offered)})`,
    },
    ...offeredWithSavedValue(offered, savedEffort).map((effort) =>
      offeredEffortItem(effort, `${effort.name} effort`),
    ),
    noLimitItem("No effort limit"),
  ]
}

/** The optional `effortLimit` of `requirement.add` and `requirement.change`: none for the agent's limit. */
export const effortLimitField = (effortLimit: AgentEffortLimit | undefined) =>
  effortLimit === undefined ? {} : { effortLimit }
