import { Show } from "solid-js"
import { createPlanLimitsOfAgents } from "@/features/usage/api/agent-plan-limits.ts"
import { PlanLimitsSection } from "@/features/usage/components/plan-limits-section.tsx"
import { PeriodControl } from "@/features/usage/components/spending-choice-controls.tsx"
import { UsageInPeriod } from "@/features/usage/components/usage-in-period.tsx"
import { UsageViewControl } from "@/features/usage/components/usage-view-control.tsx"
import { createSpendingPeriodChoice } from "@/features/usage/stores/spending-choices.ts"
import { createUsageViewChoice } from "@/features/usage/stores/usage-view-choice.ts"
import { PageTop } from "@/ui/page-header.tsx"

/** Usage, over all projects: what the agents used, or what is left of each plan. */
export function UsagePage() {
  const planLimits = createPlanLimitsOfAgents()
  const viewChoice = createUsageViewChoice()
  const periodChoice = createSpendingPeriodChoice()
  const showsTokens = () => viewChoice.view() === "Tokens"
  return (
    <main class="flex grow flex-col">
      <PageTop title="Usage" />
      <div class="flex w-full grow flex-col gap-8 px-8 pt-8 pb-12">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <UsageViewControl choice={viewChoice} />
          <Show when={showsTokens()}>
            <PeriodControl choice={periodChoice} />
          </Show>
        </div>
        {/* Hidden and not removed: a new one waits for the daemon, which holds the switch back. */}
        <div class={showsTokens() ? "flex grow flex-col" : "hidden"}>
          <UsageInPeriod
            periodChoice={periodChoice}
            agentsWithoutPlanLimits={planLimits.agentsWithoutPlanLimits()}
          />
        </div>
        <Show when={!showsTokens()}>
          <PlanLimitsSection planLimits={planLimits} />
        </Show>
      </div>
    </main>
  )
}
