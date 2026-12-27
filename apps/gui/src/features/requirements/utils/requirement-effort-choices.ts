import type { AgentEffortLimit, AgentModelOffer, AgentOfferedValue } from "@agent-os/domain"

/** One entry of the effort select in the requirement panel. */
export interface EffortChoiceItem {
  readonly value: string
  readonly label: string
}

const AGENTS_LIMIT = "agents-limit"
const NO_LIMIT = "no-limit"
const UP_TO = "effort:"

/** The value of the effort select for the requirement's limit; none means the agent's limit. */
export const requirementEffortValue = (limit: AgentEffortLimit | undefined): string => {
  if (limit === undefined) return AGENTS_LIMIT
  return limit._tag === "NoLimit" ? NO_LIMIT : `${UP_TO}${limit.effort}`
}

/** The limit to save for a value of the effort select; `undefined`: the agent's limit again. */
export const requirementEffortLimitOfValue = (value: string): AgentEffortLimit | undefined => {
  if (value.startsWith(UP_TO)) return { _tag: "UpTo", effort: value.slice(UP_TO.length) }
  return value === NO_LIMIT ? { _tag: "NoLimit" } : undefined
}

const offeredEffortName = (efforts: ReadonlyArray<AgentOfferedValue>, effort: string) =>
  efforts.find((offered) => offered.value === effort)?.name ?? effort

const agentLimitName = (agentLimit: AgentEffortLimit, efforts: ReadonlyArray<AgentOfferedValue>) =>
  agentLimit._tag === "NoLimit" ? "No limit" : offeredEffortName(efforts, agentLimit.effort)

/**
 * The agent's limit from Settings first, then each effort that the agent offers from low to high,
 * then no limit. A saved effort that the agent no longer offers stays in the list.
 */
export const requirementEffortItems = (input: {
  readonly agentLimit: AgentEffortLimit
  readonly offer: AgentModelOffer | undefined
  readonly saved: AgentEffortLimit | undefined
}): ReadonlyArray<EffortChoiceItem> => {
  const offered = input.offer?.efforts ?? []
  const savedEffort = input.saved?._tag === "UpTo" ? input.saved.effort : undefined
  const efforts =
    savedEffort === undefined || offered.some((effort) => effort.value === savedEffort)
      ? offered
      : [...offered, { value: savedEffort, name: savedEffort }]
  return [
    {
      value: AGENTS_LIMIT,
      label: `Effort as in Settings (${agentLimitName(input.agentLimit, offered)})`,
    },
    ...efforts.map((effort) => ({
      value: `${UP_TO}${effort.value}`,
      label: `${effort.name} effort`,
    })),
    { value: NO_LIMIT, label: "No effort limit" },
  ]
}
