import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { defaultAgentDisplayName } from "../utils/default-agent.ts"

/**
 * The name of the default agent, which the chat of a new requirement uses. `undefined`: no agent yet.
 * Read it under `Loading`.
 */
export function createChatAgentName(): Accessor<string | undefined> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(daemon["agent.list"]().pipe(Effect.map(defaultAgentDisplayName)))
  })
}
