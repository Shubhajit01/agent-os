import { Show } from "solid-js"
import { createPlanLimitsOfAgents } from "@/features/usage/api/agent-plan-limits.ts"
import { PlanLimitsSection } from "@/features/usage/components/plan-limits-section.tsx"
import { UsageInPeriod } from "@/features/usage/components/usage-in-period.tsx"
import { UsageViewControl } from "@/features/usage/components/usage-view-control.tsx"
import { createUsageViewChoice } from "@/features/usage/stores/usage-view-choice.ts"
import { PageTop } from "@/ui/page-header.tsx"

/** Usage, over all projects: what the agents used, or what is left of each plan. */
export function UsagePage() {
  const planLimits = createPlanLimitsOfAgents()
  const viewChoice = createUsageViewChoice()
  return (
    <main class="flex grow flex-col">
      <PageTop title="Usage" />
      <div class="flex w-full grow flex-col gap-8 px-8 pt-8 pb-12">
        <UsageViewControl choice={viewChoice} />
        <Show
          when={viewChoice.view() === "Limits"}
          fallback={
            <UsageInPeriod agentsWithoutPlanLimits={planLimits.agentsWithoutPlanLimits()} />
          }
        >
          <PlanLimitsSection planLimits={planLimits} />
        </Show>
      </div>
    </main>
  )
}
