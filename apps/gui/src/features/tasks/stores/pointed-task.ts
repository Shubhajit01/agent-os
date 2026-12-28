import type { TaskId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"

/**
 * The task whose card the pointer is on, or else the one whose card the keyboard is on. The two are
 * kept apart, so a mouse that passes over a card does not end what the keyboard shows.
 */
export function createPointedTask(): {
  readonly pointedTask: Accessor<TaskId | undefined>
  readonly hover: (task: TaskId | undefined) => void
  readonly focus: (task: TaskId | undefined) => void
} {
  const [hoveredTask, hover] = createSignal<TaskId | undefined>(undefined)
  const [focusedTask, focus] = createSignal<TaskId | undefined>(undefined)
  return { pointedTask: () => hoveredTask() ?? focusedTask(), hover, focus }
}
