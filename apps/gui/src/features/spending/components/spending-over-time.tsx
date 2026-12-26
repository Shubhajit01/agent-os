import type { SpendingOverview, SpendingPeriod } from "@agent-os/domain"
import { amountInWords, axisAmountInWords, type SpendingMeasure } from "@/lib/spending-amounts.ts"
import { SectionHeading } from "@/ui/page-header.tsx"
import { ChartLegend, StackedBarChart } from "@/ui/stacked-bar-chart.tsx"
import { amountsByWork, CHART_PART_NAMES, spendingBarsOf } from "../utils/spending-chart.ts"

/** The chart: each day or month, split by the kind of work. */
export function SpendingOverTime(props: {
  overview: SpendingOverview
  period: SpendingPeriod
  measure: SpendingMeasure
}) {
  const title = () => (props.period === "Last12Months" ? "Each month" : "Each day")
  const legendParts = () => {
    const amounts = amountsByWork(props.overview.byWork, props.measure)
    return CHART_PART_NAMES.map((name, index) => ({
      name,
      amount: amountInWords(amounts[index] ?? 0, props.measure),
    }))
  }
  return (
    <section class="flex flex-col gap-4">
      <div class="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
        <SectionHeading>{title()}</SectionHeading>
        <ChartLegend parts={legendParts()} />
      </div>
      <StackedBarChart
        label={title()}
        parts={CHART_PART_NAMES}
        bars={spendingBarsOf(props.overview.intervals, props.period, props.measure)}
        smallestStep={props.measure._tag === "Tokens" ? 1 : 0}
        nameAmount={(amount) => amountInWords(amount, props.measure)}
        nameScaleAmount={(amount, step) => axisAmountInWords(amount, step, props.measure)}
      />
    </section>
  )
}
