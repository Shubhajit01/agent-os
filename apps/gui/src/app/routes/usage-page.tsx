import { PlanLimitsOfAgents } from "@/features/usage/components/plan-limits-of-agents.tsx"
import { UsageInPeriod } from "@/features/usage/components/usage-in-period.tsx"
import { PageTop } from "@/ui/page-header.tsx"

/** Usage: how much of each plan is used, then what the agents used, over all projects. */
export function UsagePage() {
  return (
    <main class="flex grow flex-col">
      <PageTop title="Usage" />
      <div class="flex w-full flex-col gap-12 px-8 pt-8 pb-12">
        <PlanLimitsOfAgents />
        <UsageInPeriod />
      </div>
    </main>
  )
}
