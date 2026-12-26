import { MergedCodeNotices } from "@/features/projects/components/merged-code-notices.tsx"
import { TasksPageOverview } from "@/features/tasks/components/tasks-page-overview.tsx"
import { PageHeader } from "@/ui/page-header.tsx"

/** Tasks: every task of every locked requirement, and what happens with it now. */
export function TasksPage() {
  return (
    <main class="mx-auto flex w-full max-w-260 grow flex-col gap-8 px-8 pt-16 pb-12">
      <PageHeader title="Tasks" lead="An agent starts a task when the tasks it needs are merged." />
      <MergedCodeNotices />
      <TasksPageOverview />
    </main>
  )
}
