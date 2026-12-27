import type { ProjectId, RequirementId, TaskId } from "@agent-os/domain"
import { useParams } from "@solidjs/router"
import { Show } from "solid-js"
import { RequirementTaskGraphView } from "@/features/tasks/components/requirement-task-graph-view.tsx"

/**
 * The graph of one requirement's tasks, with one task chosen when the address names it. It fills the
 * window under the project's tabs, so the graph and the task's detail each scroll on their own; a very
 * low window scrolls the page.
 */
export function TaskGraphPage() {
  const params = useParams<{ project: string; requirement: string; task?: string }>()
  return (
    <div class="flex h-0 min-h-140 min-w-0 grow flex-col">
      <Show when={`${params.project}/${params.requirement}`} keyed>
        <RequirementTaskGraphView
          project={params.project as ProjectId}
          requirement={params.requirement as RequirementId}
          chosenTask={params.task as TaskId | undefined}
        />
      </Show>
    </div>
  )
}
