import { SpendingPageOverview } from "@/features/spending/components/spending-page-overview.tsx"
import { PageTop } from "@/ui/page-header.tsx"

/** Spending: what the agents cost, over all projects. */
export function SpendingPage() {
  return (
    <main class="flex grow flex-col">
      <PageTop title="Spending" />
      <div class="flex w-full flex-col gap-8 px-8 pt-8 pb-12">
        <p class="text-base text-zinc-600">
          Costs are your agents' own estimates at API prices. With a subscription, this is not what
          you pay.
        </p>
        <SpendingPageOverview />
      </div>
    </main>
  )
}
