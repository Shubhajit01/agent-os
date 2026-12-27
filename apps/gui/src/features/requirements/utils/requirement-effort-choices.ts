import type { AgentEffortLimit, AgentModelOffer } from "@agent-os/domain"
import {
  type ChoiceItem,
  effortLimitValue,
  noLimitItem,
  offeredEffortItem,
  offeredWithSavedValue,
} from "@/lib/effort-limit-choices.ts"

/** The limit that counts for the requirement: its own, else the agent's limit from Settings. */
export const effortLimitThatCounts = (input: {
  readonly agentLimit: AgentEffortLimit
  readonly saved: AgentEffortLimit | undefined
}): AgentEffortLimit => input.saved ?? input.agentLimit

const effortOfLimit = (limit: AgentEffortLimit | undefined) =>
  limit?._tag === "UpTo" ? limit.effort : undefined

/** The value of the effort select: the limit that counts, so the select names that effort. */
export const requirementEffortValue = (input: {
  readonly agentLimit: AgentEffortLimit
  readonly saved: AgentEffortLimit | undefined
}): string => effortLimitValue(effortLimitThatCounts(input))

/**
 * Each effort that the agent offers from low to high, by its name ("Medium"), then "No limit". The
 * agent's limit and the saved effort stay in the list when the agent does not offer them, so the
 * select can name them and the user can go back to the agent's limit.
 */
export const requirementEffortItems = (input: {
  readonly agentLimit: AgentEffortLimit
  readonly offer: AgentModelOffer | undefined
  readonly saved: AgentEffortLimit | undefined
}): ReadonlyArray<ChoiceItem> => {
  const withAgentLimit = offeredWithSavedValue(
    input.offer?.efforts ?? [],
    effortOfLimit(input.agentLimit),
  )
  return [
    ...offeredWithSavedValue(withAgentLimit, effortOfLimit(input.saved)).map((effort) =>
      offeredEffortItem(effort, effort.name),
    ),
    noLimitItem("No limit"),
  ]
}

/** The optional `effortLimit` of `requirement.add` and `requirement.change`: none for the agent's limit. */
export const effortLimitField = (effortLimit: AgentEffortLimit | undefined) =>
  effortLimit === undefined ? {} : { effortLimit }
