import type {
  AgentEffortLimit,
  AgentModelChoice,
  AgentModelOffer,
  AgentOfferedValue,
} from "@agent-os/domain"

/** One entry of a select on the Settings page. */
export interface ChoiceItem {
  readonly value: string
  readonly label: string
}

const AUTO = "auto"
const AGENTS_OWN_CHOICE = "agents-own-choice"
const ONE_MODEL = "model:"
const NO_LIMIT = "no-limit"
const UP_TO = "effort:"

/** The value of the model select for a saved choice. */
export const modelChoiceValue = (choice: AgentModelChoice): string => {
  switch (choice._tag) {
    case "Auto":
      return AUTO
    case "AgentsOwnChoice":
      return AGENTS_OWN_CHOICE
    case "OneModel":
      return `${ONE_MODEL}${choice.model}`
  }
}

/** The choice to save for a value of the model select. */
export const modelChoiceOfValue = (value: string): AgentModelChoice => {
  if (value === AUTO) return { _tag: "Auto" }
  if (value.startsWith(ONE_MODEL)) return { _tag: "OneModel", model: value.slice(ONE_MODEL.length) }
  return { _tag: "AgentsOwnChoice" }
}

/** The value of the effort select for a saved limit. */
export const effortLimitValue = (limit: AgentEffortLimit): string =>
  limit._tag === "NoLimit" ? NO_LIMIT : `${UP_TO}${limit.effort}`

/** The limit to save for a value of the effort select. */
export const effortLimitOfValue = (value: string): AgentEffortLimit =>
  value.startsWith(UP_TO)
    ? { _tag: "UpTo", effort: value.slice(UP_TO.length) }
    : { _tag: "NoLimit" }

/** A saved value that the agent no longer offers stays in the list, so the select can show it. */
const withSavedValue = (
  offered: ReadonlyArray<AgentOfferedValue>,
  saved: string | undefined,
): ReadonlyArray<AgentOfferedValue> =>
  saved === undefined || offered.some((value) => value.value === saved)
    ? offered
    : [...offered, { value: saved, name: saved }]

/** Auto, the agent's own choice, then each model that the agent offers. */
export const modelChoiceItems = (input: {
  readonly agentName: string
  readonly offer: AgentModelOffer | undefined
  readonly saved: AgentModelChoice
}): ReadonlyArray<ChoiceItem> => {
  const savedModel = input.saved._tag === "OneModel" ? input.saved.model : undefined
  return [
    { value: AUTO, label: "Auto" },
    { value: AGENTS_OWN_CHOICE, label: `Same as in ${input.agentName}` },
    ...withSavedValue(input.offer?.models ?? [], savedModel).map((model) => ({
      value: `${ONE_MODEL}${model.value}`,
      label: model.name,
    })),
  ]
}

/** No limit, then each effort that the agent offers, from low to high. */
export const effortLimitItems = (input: {
  readonly offer: AgentModelOffer | undefined
  readonly saved: AgentEffortLimit
}): ReadonlyArray<ChoiceItem> => {
  const savedEffort = input.saved._tag === "UpTo" ? input.saved.effort : undefined
  return [
    { value: NO_LIMIT, label: "No limit" },
    ...withSavedValue(input.offer?.efforts ?? [], savedEffort).map((effort) => ({
      value: `${UP_TO}${effort.value}`,
      label: effort.name,
    })),
  ]
}
