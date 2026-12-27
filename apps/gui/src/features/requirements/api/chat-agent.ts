import type { Agent } from "@agent-os/domain"
import { type Accessor, createMemo } from "solid-js"
import { agentListQuestion } from "@/lib/agent-list.ts"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { createAnswerOnScreen } from "@/lib/kept-answers.ts"

/**
 * The default agent, which the chat of a new requirement uses. `undefined`: no agent yet. Read it
 * under `Loading`.
 */
export function createChatAgent(): Accessor<Agent | undefined> {
  const changeCount = useDaemonChangeCount()
  const agents = createAnswerOnScreen(() => {
    changeCount()
    return agentListQuestion
  })
  return createMemo(() => agents().find(({ isDefault }) => isDefault))
}
