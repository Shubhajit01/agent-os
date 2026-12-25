import { ActivityPageOverview } from "@/features/activity/components/activity-page-overview.tsx"

/** Activity: everything that happened, newest first. */
export function ActivityPage() {
  return (
    <main class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-16 pb-12">
      <div class="flex flex-col gap-2">
        <h1 class="text-3xl font-semibold tracking-tight">Activity</h1>
        <p class="text-base text-zinc-600">
          Everything that happened, newest first. What needs you is also on Home.
        </p>
      </div>
      <ActivityPageOverview />
    </main>
  )
}
