import { Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { createTaskRetrying } from "../stores/task-retrying.ts"
import type { TaskRow } from "../utils/task-groups.ts"

/** "Try again" on a failed task. Show it only while the task can be retried. */
export function RetryTaskButton(props: { row: TaskRow; variant: "primary" | "outline" }) {
  const retrying = createTaskRetrying()
  const isBusy = () => {
    const tag = retrying.retryingState()._tag
    return tag === "Retrying" || tag === "Retried"
  }
  const failureReason = () => {
    const state = retrying.retryingState()
    return state._tag === "Failed" ? state.reason : undefined
  }
  return (
    <span class="flex flex-col items-start gap-1">
      <Button
        variant={props.variant}
        busy={isBusy()}
        onClick={() => retrying.retryTask(props.row.project.id, props.row.task.id)}
      >
        Try again
      </Button>
      <Show when={failureReason()}>{(reason) => <AlertText>{reason()}</AlertText>}</Show>
    </span>
  )
}
