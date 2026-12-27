import type { SpendingPeriod } from "@agent-os/domain"
import { Show } from "solid-js"
import type { measuresOf, SpendingMeasure } from "@/lib/spending-amounts.ts"
import { SegmentedControl } from "@/ui/segmented-control.tsx"
import {
  nameOfMeasure,
  type SpendingMeasureChoice,
  type SpendingPeriodChoice,
} from "../stores/spending-choices.ts"

const PERIOD_ITEMS = [
  { value: "Last7Days", label: "7 days" },
  { value: "Last30Days", label: "30 days" },
  { value: "Last12Months", label: "12 months" },
] as const satisfies ReadonlyArray<{ value: SpendingPeriod; label: string }>

/** A currency is named only when there is more than one. */
const measureItemsOf = (measures: ReadonlyArray<SpendingMeasure>) => {
  const hasOneCurrency = measures.filter(({ _tag }) => _tag === "Cost").length === 1
  return measures.map((measure) => ({
    value: nameOfMeasure(measure),
    label: measure._tag === "Cost" && hasOneCurrency ? "Cost" : nameOfMeasure(measure),
  }))
}

export function PeriodControl(props: { choice: SpendingPeriodChoice }) {
  return (
    <SegmentedControl
      label="Period"
      items={PERIOD_ITEMS}
      value={props.choice.period()}
      onValueChange={(period) => props.choice.showPeriod(period)}
    />
  )
}

/** What the charts count. Not there when the agents gave no cost: then there are only tokens. */
export function MeasureControl(props: {
  choice: SpendingMeasureChoice
  measures: ReturnType<typeof measuresOf>
}) {
  return (
    <Show when={props.measures.length > 1}>
      <div class="flex justify-end">
        <SegmentedControl
          label="Show"
          items={measureItemsOf(props.measures)}
          value={nameOfMeasure(props.choice.measure())}
          onValueChange={(name) => props.choice.showMeasure(name)}
        />
      </div>
    </Show>
  )
}
