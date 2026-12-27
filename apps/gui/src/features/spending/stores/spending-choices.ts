import type { SpendingPeriod, SpendingTotal } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { measuresOf, type SpendingMeasure, TOKENS } from "@/lib/spending-amounts.ts"

export const PERIOD_AT_FIRST: SpendingPeriod = "Last30Days"

export interface SpendingPeriodChoice {
  readonly period: Accessor<SpendingPeriod>
  readonly showPeriod: (period: SpendingPeriod) => void
}

/** The period that the whole Spending page shows. */
export function createSpendingPeriodChoice(): SpendingPeriodChoice {
  const [period, setPeriod] = createSignal<SpendingPeriod>(PERIOD_AT_FIRST)
  return { period, showPeriod: (next) => setPeriod(next) }
}

/** `Tokens`, or the currency of a cost. */
export const nameOfMeasure = (measure: SpendingMeasure) =>
  measure._tag === "Tokens" ? "Tokens" : measure.currency

export interface SpendingMeasureChoice {
  readonly measure: Accessor<SpendingMeasure>
  readonly showMeasure: (name: string) => void
}

/**
 * What the charts count. At first that is money, or tokens when no agent gave a cost; also when the
 * chosen currency is not in `total` any more.
 */
export function createSpendingMeasureChoice(total: Accessor<SpendingTotal>): SpendingMeasureChoice {
  const [chosenName, setChosenName] = createSignal<string>()
  return {
    measure: () => {
      const measures = measuresOf(total())
      return (
        measures.find((measure) => nameOfMeasure(measure) === chosenName()) ?? measures[0] ?? TOKENS
      )
    },
    showMeasure: (name) => setChosenName(name),
  }
}
