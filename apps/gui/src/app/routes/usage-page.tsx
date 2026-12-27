import { createPlanLimitsOfAgents } from "@/features/usage/api/agent-plan-limits.ts"
import { PlanLimitsSection } from "@/features/usage/components/plan-limits-section.tsx"
import { UsageInPeriod } from "@/features/usage/components/usage-in-period.tsx"
import { PageTop } from "@/ui/page-header.tsx"

/** Usage: how much of each plan is used, then what the agents used, over all projects. */
export function UsagePage() {
  const planLimits = createPlanLimitsOfAgents()
  return (
    <main class="flex grow flex-col">
      <PageTop title="Usage" />
      <div class="flex w-full flex-col gap-12 px-8 pt-8 pb-12">
        <PlanLimitsSection planLimits={planLimits} />
        <UsageInPeriod agentsWithoutPlanLimits={planLimits.agentsWithoutPlanLimits()} />
      </div>
    </main>
  )
}
