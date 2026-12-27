import { Show } from "solid-js"
import { agentWorksOnTask, type TaskRow, taskNote } from "../utils/task-groups.ts"
import { NewestAgentActivity } from "./agent-activity-log.tsx"

/** The question that blocks the task comes first; then, while an agent works, its newest step. */
export function TaskRowNote(props: { row: TaskRow }) {
  const attemptToFollow = () =>
    props.row.blockingQuestion === undefined && agentWorksOnTask(props.row.task)
      ? props.row.task.attempts
      : undefined
  return (
    <Show when={attemptToFollow()} keyed fallback={taskNote(props.row)}>
      <NewestAgentActivity row={props.row} textBeforeFirstActivity={taskNote(props.row)} />
    </Show>
  )
}
