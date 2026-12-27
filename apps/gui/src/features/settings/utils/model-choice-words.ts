import type { AgentEffortLimit, AgentModelChoice, AgentModelOffer } from "@agent-os/domain"
import {
  type ChoiceItem,
  effortLimitOfValue as effortLimitOfAnyValue,
  noLimitItem,
  offeredEffortItem,
  offeredWithSavedValue,
} from "@/lib/effort-limit-choices.ts"

const AUTO = "auto"
const AGENTS_OWN_CHOICE = "agents-own-choice"
const ONE_MODEL = "model:"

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

/** The limit to save for a value of the effort select; any other value is no limit. */
export const effortLimitOfValue = (value: string): AgentEffortLimit =>
  effortLimitOfAnyValue(value) ?? { _tag: "NoLimit" }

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
    ...offeredWithSavedValue(input.offer?.models ?? [], savedModel).map((model) => ({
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
    noLimitItem("No limit"),
    ...offeredWithSavedValue(input.offer?.efforts ?? [], savedEffort).map((effort) =>
      offeredEffortItem(effort, effort.name),
    ),
  ]
}
