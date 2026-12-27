import type { SpendingPeriod } from "@agent-os/domain"
import { Loading, Show } from "solid-js"
import { CoinOverChartDrawing } from "@/components/empty-state-drawings.tsx"
import { measuresOf } from "@/lib/spending-amounts.ts"
import { EmptyState } from "@/ui/empty-state.tsx"
import { createAgentsWithoutPlanLimits } from "../api/agent-plan-limits.ts"
import { createSpendingOverview } from "../api/spending-overview.ts"
import {
  createSpendingMeasureChoice,
  createSpendingPeriodChoice,
} from "../stores/spending-choices.ts"
import { everyCostIsOf, withoutCosts } from "../utils/shown-costs.ts"
import { SpendingBreakdown } from "./spending-breakdown.tsx"
import { MeasureControl, PeriodControl } from "./spending-choice-controls.tsx"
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
export function UsageInPeriod() {
  const periodChoice = createSpendingPeriodChoice()
  const overview = createSpendingOverview(periodChoice.period)
  const agentsWithoutPlanLimits = createAgentsWithoutPlanLimits()
  const total = () =>
    everyCostIsOf(overview().byAgent, agentsWithoutPlanLimits())
      ? overview().total
      : withoutCosts(overview().total)
  const measureChoice = createSpendingMeasureChoice(total)
  return (
    <Loading fallback={<UsageLoading />}>
      <div class="flex grow flex-col gap-10">
        <div class="flex flex-wrap justify-between gap-4">
          <PeriodControl choice={periodChoice} />
          <MeasureControl choice={measureChoice} measures={measuresOf(total())} />
        </div>
        <Show
          when={overview().total.runs > 0}
          fallback={
            <EmptyState
              drawing={<CoinOverChartDrawing />}
              title={NO_RUN_TITLES[periodChoice.period()]}
            />
          }
        >
          <SpendingTotals total={total()} />
          <SpendingOverTime
            overview={overview()}
            period={periodChoice.period()}
            measure={measureChoice.measure()}
          />
          <SpendingBreakdown overview={overview()} measure={measureChoice.measure()} />
          <TopRequirements overview={overview()} measure={measureChoice.measure()} />
        </Show>
      </div>
    </Loading>
  )
}
