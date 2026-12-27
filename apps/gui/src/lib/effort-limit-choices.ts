import type { AgentEffortLimit, AgentOfferedValue } from "@agent-os/domain"

/** One entry of a model or effort select. */
export interface ChoiceItem {
  readonly value: string
  readonly label: string
}

const NO_LIMIT = "no-limit"
const UP_TO = "effort:"

/** The value of an effort select for a limit. */
export const effortLimitValue = (limit: AgentEffortLimit): string =>
  limit._tag === "NoLimit" ? NO_LIMIT : `${UP_TO}${limit.effort}`

/** The limit for a value of an effort select; `undefined`: the value is no limit of its own. */
export const effortLimitOfValue = (value: string): AgentEffortLimit | undefined => {
  if (value.startsWith(UP_TO)) return { _tag: "UpTo", effort: value.slice(UP_TO.length) }
  return value === NO_LIMIT ? { _tag: "NoLimit" } : undefined
}

/** The item of one effort that the agent offers. */
export const offeredEffortItem = (effort: AgentOfferedValue, label: string): ChoiceItem => ({
  value: `${UP_TO}${effort.value}`,
  label,
})

/** The item of no limit. */
export const noLimitItem = (label: string): ChoiceItem => ({ value: NO_LIMIT, label })

/** A saved value that the agent no longer offers stays in the list, so the select can show it. */
export const offeredWithSavedValue = (
  offered: ReadonlyArray<AgentOfferedValue>,
  saved: string | undefined,
): ReadonlyArray<AgentOfferedValue> =>
  saved === undefined || offered.some((value) => value.value === saved)
    ? offered
    : [...offered, { value: saved, name: saved }]
