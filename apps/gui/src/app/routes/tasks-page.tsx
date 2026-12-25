import { TasksPageOverview } from "@/features/tasks/components/tasks-page-overview.tsx"

/** Tasks: every task of every locked requirement, grouped by status. */
export function TasksPage() {
  return (
    <main class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-16 pb-12">
      <div class="flex flex-col gap-2">
        <h1 class="text-3xl font-semibold tracking-tight">Tasks</h1>
        <p class="text-base text-zinc-600">
          Every task from every locked requirement. An agent starts a task when the tasks it needs
          are merged.
        </p>
      </div>
      <TasksPageOverview />
    </main>
  )
}
