import type { AgentModelOffer, AgentName } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/** What an agent says it offers, or why Agent OS could not ask it (such as: not signed in). */
export type AgentModelOfferState =
  | { readonly _tag: "Offered"; readonly offer: AgentModelOffer }
  | { readonly _tag: "CannotAsk"; readonly reason: string }

/**
 * The models and efforts of one agent (`agent.modelOffer`). It starts the agent, so it loads once
 * for each row, apart from the page, and never again when the page reloads. Read it under
 * `Loading`.
 */
export function createAgentModelOffer(name: Accessor<AgentName>): Accessor<AgentModelOfferState> {
  const daemon = useDaemonClient()
  // Decision: the name in its own memo, because a page reload gives a new agent with the same name.
  const sameName = createMemo(name)
  return createMemo(() =>
    askDaemon(
      Effect.match(daemon["agent.modelOffer"]({ name: sameName() }), {
        onSuccess: (offer): AgentModelOfferState => ({ _tag: "Offered", offer }),
        onFailure: (error): AgentModelOfferState => ({
          _tag: "CannotAsk",
          reason: daemonErrorMessage(error),
        }),
      }),
    ),
  )
}
