import type { SpendingTotal } from "@agent-os/domain"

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

/** `amount` comes from `amountOf`: nothing means that no agent gave a cost. */
export const amountInWords = (amount: number | undefined, measure: SpendingMeasure): string => {
  if (amount === undefined) return "No cost given"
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
export const spentInWords = (total: SpendingTotal): string =>
  total.costs.length === 0
    ? amountInWords(total.tokens, TOKENS)
    : total.costs.map(({ amount, currency }) => costInWords(amount, currency)).join(" + ")

const runsInWords = (runs: number) => `${runs} agent ${runs === 1 ? "run" : "runs"}`

/** What a `spentInWords` stands for: where the cost comes from, and what it leaves out. */
export const spendingDetailsInWords = (total: SpendingTotal): string => {
  const tokensAndRuns = `${amountInWords(total.tokens, TOKENS)} in ${runsInWords(total.runs)}.`
  if (total.costs.length === 0) return `${tokensAndRuns} The agent gave no cost.`
  const estimate =
    "The agent's own estimate at API prices. With a subscription, this is not what you pay."
  return total.runsWithoutCost === 0
    ? `${estimate} ${tokensAndRuns}`
    : `${estimate} ${tokensAndRuns} ${total.runsWithoutCost} of them gave no cost.`
}
