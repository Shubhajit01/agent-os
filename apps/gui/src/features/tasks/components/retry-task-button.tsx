import { Button } from "@/ui/button.tsx"
import { createTaskRetrying } from "../stores/task-retrying.ts"
import type { TaskRow } from "../utils/task-groups.ts"

/** "Try again" on a failed task. Show it only while the task can be retried. */
export function RetryTaskButton(props: { row: TaskRow; variant: "primary" | "outline" }) {
  const retrying = createTaskRetrying()
  return (
    <Button
      variant={props.variant}
      onClick={() => retrying.retryTask(props.row.project.id, props.row.task)}
    >
      Try again
    </Button>
  )
}
