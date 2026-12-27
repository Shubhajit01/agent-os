import type { Agent } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

/**
 * The default agent, which the chat of a new requirement uses. `undefined`: no agent yet. Read it
 * under `Loading`.
 */
export function createChatAgent(): Accessor<Agent | undefined> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(
      daemon["agent.list"]().pipe(
        Effect.map((agents) => agents.find(({ isDefault }) => isDefault)),
      ),
    )
  })
}
