import type { TaskId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

/** The task whose card the pointer or the keyboard is on. */
export function createPointedTask(): {
  readonly pointedTask: Accessor<TaskId | undefined>
  readonly pointAt: (task: TaskId | undefined) => void
} {
  const [pointedTask, pointAt] = createSignal<TaskId | undefined>(undefined)
  return { pointedTask, pointAt }
}
