import { SpendingPageOverview } from "@/features/spending/components/spending-page-overview.tsx"
import { PageHeader } from "@/ui/page-header.tsx"

/** Spending: what the agents cost, over all projects. */
export function SpendingPage() {
  return (
    <main class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-16 pb-12">
      <PageHeader
        title="Spending"
        lead="Costs are your agents' own estimates at API prices. With a subscription, this is not what you pay."
      />
      <SpendingPageOverview />
    </main>
  )
}
