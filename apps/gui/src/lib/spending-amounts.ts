import type { AgentWorkKind, SpendingTotal } from "@agent-os/domain"

/** The name of each kind of agent work, the same on every screen. */
export const AGENT_WORK_NAMES: Record<AgentWorkKind, string> = {
  TaskAttempt: "Tasks",
  Planning: "Planning",
  RequirementChat: "Requirement chats",
}

/** What an amount of spending is counted in: money of one currency, or tokens. */
export type SpendingMeasure =
  { readonly _tag: "Cost"; readonly currency: string } | { readonly _tag: "Tokens" }

export const TOKENS: SpendingMeasure = { _tag: "Tokens" }

/** Every measure that `total` has an amount in: each currency, then tokens. */
export const measuresOf = (total: SpendingTotal): ReadonlyArray<SpendingMeasure> => [
  ...total.costs.map(({ currency }): SpendingMeasure => ({ _tag: "Cost", currency })),
  TOKENS,
]

/** Nothing when no agent gave a cost in the measure's currency: that is not the same as zero. */
export const amountOf = (total: SpendingTotal, measure: SpendingMeasure): number | undefined =>
  measure._tag === "Tokens"
    ? total.tokens
    : total.costs.find(({ currency }) => currency === measure.currency)?.amount

/** ISO 4217 codes have this form. An agent may also count in a unit such as `credits`. */
const isCurrencyCode = (currency: string) => /^[A-Z]{3}$/.test(currency)

const numberInWords = (amount: number, options: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat("en-US", options).format(amount)

const moneyInWords = (amount: number, currency: string, options: Intl.NumberFormatOptions = {}) =>
  isCurrencyCode(currency)
    ? numberInWords(amount, { style: "currency", currency, ...options })
    : `${numberInWords(amount, { maximumFractionDigits: 2, ...options })} ${currency}`

const SMALLEST_SHOWN_COST = 0.01

/** `$3.25`, `<$0.01`, or `12.5 credits`. */
export const costInWords = (amount: number, currency: string): string =>
  amount > 0 && amount < SMALLEST_SHOWN_COST
    ? `<${moneyInWords(SMALLEST_SHOWN_COST, currency)}`
    : moneyInWords(amount, currency)

/** `950`, `12.4K` or `3.1M`. */
export const tokensInWords = (tokens: number): string =>
  numberInWords(tokens, { notation: "compact", maximumFractionDigits: 1 })

const NO_COST_GIVEN = "No cost given"

/** `amount` comes from `amountOf`: nothing means that no agent gave a cost. */
export const amountInWords = (amount: number | undefined, measure: SpendingMeasure): string => {
  if (amount === undefined) return NO_COST_GIVEN
  return measure._tag === "Tokens"
    ? `${tokensInWords(amount)} tokens`
    : costInWords(amount, measure.currency)
}

/** How many decimals show `step` exactly: 0 for 10, 2 for 0.5 (as in `$0.50`), 3 for 0.025. */
const decimalsOf = (step: number) => {
  if (Number.isInteger(step)) return 0
  const decimals = step.toFixed(12).replace(/0+$/, "").split(".")[1] ?? ""
  return Math.max(2, decimals.length)
}

/** The numbers beside a chart, whose lines are `step` apart: all with the same decimals. */
export const axisAmountInWords = (
  amount: number,
  step: number,
  measure: SpendingMeasure,
): string => {
  if (measure._tag === "Tokens") return tokensInWords(amount)
  const decimals = decimalsOf(step)
  return moneyInWords(amount, measure.currency, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

/** An agent that stopped at once, such as one that is not signed in, used nothing. */
export const nothingIsSpent = (total: SpendingTotal): boolean =>
  total.tokens === 0 && total.costs.every(({ amount }) => amount === 0)

/** `$3.25`, or tokens when no agent gave a cost. Two currencies stay apart: `$3.25 + 5 credits`. */
export const spentInWords = (total: SpentAmounts): string =>
  total.costs.length === 0 ? amountInWords(total.tokens, TOKENS) : costsInWords(total)

/** The money of one amount, without tokens: `$3.25`, `$3.25 + 5 credits`, or "No cost given". */
export const costsInWords = (total: Pick<SpendingTotal, "costs">): string =>
  total.costs.length === 0
    ? NO_COST_GIVEN
    : total.costs.map(({ amount, currency }) => costInWords(amount, currency)).join(" + ")

/** What an amount leaves out: where the cost comes from, and the runs whose agent gave none. */
export const spendingNoteInWords = (total: SpendingTotal): string => {
  if (total.costs.length === 0) return "The agent gave no cost."
  const estimate =
    "The agent's own estimate at API prices. With a subscription, this is not what you pay."
  return total.runsWithoutCost === 0
    ? estimate
    : `${estimate} ${total.runsWithoutCost} of ${total.runs} agent runs gave no cost.`
}

/** The amounts of a total, without how many runs it has. */
type SpentAmounts = Pick<SpendingTotal, "tokens" | "costs">

/** What one of `count` equal parts of `total` used. */
export const averageSpending = (total: SpentAmounts, count: number): SpentAmounts => ({
  tokens: Math.round(total.tokens / count),
  costs: total.costs.map(({ amount, currency }) => ({ amount: amount / count, currency })),
})

/** One line of what an amount is made of. */
export interface SpendingPart {
  readonly name: string
  readonly total: SpendingTotal
}

const WORK_IN_ORDER_OF_A_REQUIREMENT = ["RequirementChat", "Planning", "TaskAttempt"] as const

/** A requirement's amount in parts: its chat, its plans, its tasks, in the order they happen. */
export const partsOfRequirementSpending = (
  byWork: ReadonlyArray<{ readonly work: AgentWorkKind; readonly total: SpendingTotal }>,
): ReadonlyArray<SpendingPart> =>
  WORK_IN_ORDER_OF_A_REQUIREMENT.flatMap((work) => {
    const spending = byWork.find((part) => part.work === work)
    return spending === undefined ? [] : [{ name: AGENT_WORK_NAMES[work], total: spending.total }]
  })

/** A task's amount in parts: one for each attempt, the first first. */
export const partsOfTaskSpending = (
  byAttempt: ReadonlyArray<{ readonly attempt: number; readonly total: SpendingTotal }>,
): ReadonlyArray<SpendingPart> =>
  byAttempt.map(({ attempt, total }) => ({ name: `Attempt ${attempt}`, total }))
