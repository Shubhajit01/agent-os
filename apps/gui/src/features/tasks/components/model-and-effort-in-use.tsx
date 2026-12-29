import type { TaskId } from "@agent-os/domain"
import { Errored, Loading, Show } from "solid-js"
import { useAgentSpending } from "@/lib/agent-spending.ts"

/**
 * The model and effort of one attempt of a task. Shows nothing until the agent reports its first
 * usage, and when it cannot be read: the panel works without them.
 */
export function ModelAndEffortInUse(props: { task: TaskId; attempt: number }) {
  const spending = useAgentSpending()
  const modelInUse = () =>
    spending.onTask(props.task)?.byAttempt.find(({ attempt }) => attempt === props.attempt)
      ?.modelInUse
  return (
    <Errored fallback={null}>
      <Loading>
        <Show when={modelInUse()?.model}>{(model) => <span>Model {model()}</span>}</Show>
        <Show when={modelInUse()?.effort}>{(effort) => <span>Effort {effort()}</span>}</Show>
      </Loading>
    </Errored>
  )
}
