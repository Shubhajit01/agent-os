import { agentDisplayName, type SpendingOverview, type SpendingTotal } from "@agent-os/domain"
import { amountInWords, amountOf, type SpendingMeasure } from "@/lib/spending-amounts.ts"

/** The amount of `total`, or why there is none. */
export const totalInWords = (total: SpendingTotal, measure: SpendingMeasure): string => {
  const amount = amountOf(total, measure)
  return amount === undefined ? "No cost given" : amountInWords(amount, measure)
}

/** The largest amount first. A total with no amount in `measure` comes last. */
export const largestFirst = <Row extends { readonly total: SpendingTotal }>(
  rows: ReadonlyArray<Row>,
  measure: SpendingMeasure,
): ReadonlyArray<Row> =>
  [...rows].sort((a, b) => (amountOf(b.total, measure) ?? -1) - (amountOf(a.total, measure) ?? -1))

const rankedBarsOf = (
  rows: ReadonlyArray<{ readonly name: string; readonly total: SpendingTotal }>,
  measure: SpendingMeasure,
) =>
  largestFirst(rows, measure).map(({ name, total }) => ({
    name,
    amount: amountOf(total, measure) ?? 0,
    amountInWords: totalInWords(total, measure),
  }))

export const agentBarsOf = (byAgent: SpendingOverview["byAgent"], measure: SpendingMeasure) =>
  rankedBarsOf(
    byAgent.map(({ agent, total }) => ({ name: agentDisplayName(agent), total })),
    measure,
  )

export const projectBarsOf = (byProject: SpendingOverview["byProject"], measure: SpendingMeasure) =>
  rankedBarsOf(
    byProject.map(({ name, total }) => ({ name: name ?? "Removed project", total })),
    measure,
  )
