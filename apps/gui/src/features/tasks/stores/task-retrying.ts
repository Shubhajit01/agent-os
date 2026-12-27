import type { Task } from "@agent-os/domain"
import { ApiError } from "@agent-os/protocol"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"
import type { TaskRow } from "../utils/task-groups.ts"

/** Where "Try again" is. `Retried` lasts until the task shows its new status. */
export type TaskRetryingState =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Retrying" }
  | { readonly _tag: "Retried" }
  | { readonly _tag: "Failed"; readonly reason: string }

export interface TaskRetrying {
  readonly retryingState: Accessor<TaskRetryingState>
  readonly retryTask: (project: TaskRow["project"]["id"], task: Task["id"]) => void
}

const whyRetryFailed = (error: unknown): string =>
  error instanceof ApiError && error.code === "TaskCannotBeRetried"
    ? `${error.message}.`
    : "The task did not start again."

/** "Try again" on a failed task. The new status comes through `daemon.watch`. */
export function createTaskRetrying(): TaskRetrying {
  const daemon = useDaemonClientForChanges()
  const [retryingState, setRetryingState] = createSignal<TaskRetryingState>({ _tag: "Idle" })
  return {
    retryingState,
    retryTask: (project, task) => {
      setRetryingState({ _tag: "Retrying" })
      askDaemon(daemon["task.retry"]({ project, task })).then(
        () => setRetryingState({ _tag: "Retried" }),
        (error: unknown) => setRetryingState({ _tag: "Failed", reason: whyRetryFailed(error) }),
      )
    },
  }
}
