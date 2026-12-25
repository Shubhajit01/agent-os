import { ActivityPageOverview } from "@/features/activity/components/activity-page-overview.tsx"
import { PageHeader } from "@/ui/page-header.tsx"

/** Activity: everything that happened, newest first. */
export function ActivityPage() {
  return (
    <main class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-16 pb-12">
      <PageHeader
        title="Activity"
        lead="Everything that happened, newest first. What needs you is also on Home."
      />
      <ActivityPageOverview />
    </main>
  )
}
