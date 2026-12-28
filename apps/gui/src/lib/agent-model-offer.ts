import type { AgentModelOffer, AgentName } from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"

/** What an agent says it offers, or why Agent OS could not ask it (such as: not signed in). */
export type AgentModelOfferState =
  | { readonly _tag: "Offered"; readonly offer: AgentModelOffer }
  | { readonly _tag: "CannotAsk"; readonly reason: string }

/**
 * The models and efforts of one agent (`agent.modelOffer`). It starts the agent, which takes a few
 * seconds, so one answer counts as new for a minute. A reason why the agent cannot answer is not
 * kept: the user may have solved it.
 */
export const agentModelOfferQuestion = (name: AgentName): DaemonQuestion<AgentModelOfferState> => ({
  key: `model offer of ${name}`,
  ask: (daemon) =>
    Effect.match(daemon["agent.modelOffer"]({ name }), {
      onSuccess: (offer): AgentModelOfferState => ({ _tag: "Offered", offer }),
      onFailure: (error): AgentModelOfferState => ({
        _tag: "CannotAsk",
        reason: daemonErrorMessage(error),
      }),
    }),
  askSaved: (daemon) =>
    Effect.map(daemon["agent.savedFacts"]({ name }), ({ modelOffer }) =>
      modelOffer === undefined
        ? undefined
        : ({ _tag: "Offered", offer: modelOffer.offer } as const),
    ),
  answerIsNewForMillis: 60_000,
  isWorthKeeping: (state) => state._tag === "Offered",
})

/**
 * The models and efforts of one agent, apart from the page, and never asked again when the page
 * reloads. Read it under `Loading`.
 */
export function createAgentModelOffer(name: Accessor<AgentName>): Accessor<AgentModelOfferState> {
  // Decision: the name in its own memo, because a page reload gives a new agent with the same name.
  const sameName = createMemo(name)
  return createAnswerOnScreen(() => agentModelOfferQuestion(sameName()))
}
