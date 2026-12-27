import type { AgentName, SpendingPeriod } from "@agent-os/domain"
import { Loading, Show } from "solid-js"
import { CoinOverChartDrawing } from "@/components/empty-state-drawings.tsx"
import { measuresOf } from "@/lib/spending-amounts.ts"
import { EmptyState } from "@/ui/empty-state.tsx"
import { createSpendingOverview } from "../api/spending-overview.ts"
import {
  createSpendingMeasureChoice,
  type SpendingPeriodChoice,
} from "../stores/spending-choices.ts"
import { costsAreOnlyOf, withTotalsInTokens } from "../utils/shown-costs.ts"
import { SpendingBreakdown } from "./spending-breakdown.tsx"
import { MeasureControl } from "./spending-choice-controls.tsx"
import { SpendingOverTime } from "./spending-over-time.tsx"
import { SpendingTotals } from "./spending-totals.tsx"
import { TopRequirements } from "./top-requirements.tsx"
import { UsageLoading } from "./usage-loading.tsx"

const NO_RUN_TITLES: Record<SpendingPeriod, string> = {
  Last7Days: "No agent worked in the last 7 days",
  Last30Days: "No agent worked in the last 30 days",
  Last12Months: "No agent worked in the last 12 months",
}

/**
 * What the agents used in one period: totals, the chart, and what used the most. Money shows only when no
 * agent with plan limits gave a cost: with a plan, it is not what the user pays.
 */
export function UsageInPeriod(props: {
  periodChoice: SpendingPeriodChoice
  agentsWithoutPlanLimits: ReadonlySet<AgentName>
}) {
  const overview = createSpendingOverview(() => props.periodChoice.period())
  const shownOverview = () =>
    costsAreOnlyOf(overview().byAgent, props.agentsWithoutPlanLimits)
      ? overview()
      : withTotalsInTokens(overview())
  const measureChoice = createSpendingMeasureChoice(() => shownOverview().total)
  return (
    <Loading fallback={<UsageLoading />}>
      <div class="flex grow flex-col gap-10">
        <Show when={measuresOf(shownOverview().total).length > 1}>
          <div class="flex justify-end">
            <MeasureControl choice={measureChoice} measures={measuresOf(shownOverview().total)} />
          </div>
        </Show>
        <Show
          when={overview().total.runs > 0}
          fallback={
            <EmptyState
              drawing={<CoinOverChartDrawing />}
              title={NO_RUN_TITLES[props.periodChoice.period()]}
            />
          }
        >
          <SpendingTotals overview={shownOverview()} />
          <SpendingOverTime
            overview={overview()}
            period={props.periodChoice.period()}
            measure={measureChoice.measure()}
          />
          <SpendingBreakdown overview={overview()} measure={measureChoice.measure()} />
          <TopRequirements overview={overview()} measure={measureChoice.measure()} />
        </Show>
      </div>
    </Loading>
  )
}
