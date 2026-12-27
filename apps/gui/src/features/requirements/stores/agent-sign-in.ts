import type { AgentName, SetupPartState } from "@agent-os/domain"
import { Cause, Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { useComputerSetup } from "@/lib/computer-setup.ts"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** What the daemon answered to the user's last press of "Sign in". */
export type SignInAnswer =
  | { readonly _tag: "NothingAsked" }
  | { readonly _tag: "WaitingForTheAnswer" }
  | { readonly _tag: "SignedIn" }
  | { readonly _tag: "Failed"; readonly reason: string }

/** Where the sign-in to the agent of the chat is, after the agent refused a message. */
export type SignInProgress =
  | { readonly _tag: "WaitingForThePress" }
  | { readonly _tag: "OpeningThePage" }
  | { readonly _tag: "WaitingForTheBrowser" }
  | { readonly _tag: "SignedIn" }
  | { readonly _tag: "Failed"; readonly reason: string }

/** The daemon answers only at the end. Until then, `agentInSetup` shows that the page is open. */
export const signInProgressOf = (
  answer: SignInAnswer,
  agentInSetup: SetupPartState | undefined,
): SignInProgress => {
  if (answer._tag === "NothingAsked") return { _tag: "WaitingForThePress" }
  if (answer._tag !== "WaitingForTheAnswer") return answer
  const thePageIsOpen =
    agentInSetup?._tag === "InProgress" && agentInSetup.work._tag === "WaitingForUser"
  return { _tag: thePageIsOpen ? "WaitingForTheBrowser" : "OpeningThePage" }
}

export interface AgentSignIn {
  readonly signInProgress: Accessor<SignInProgress>
  /** Opens the agent's sign-in page, also when it is open already. */
  readonly signIn: () => void
}

/** Signs in to `agent`: the daemon opens the agent's page in the browser. */
export function createAgentSignIn(agent: Accessor<AgentName>): AgentSignIn {
  const daemon = useDaemonClientForChanges()
  const { setupNow } = useComputerSetup()
  const [answer, setAnswer] = createSignal<SignInAnswer>({ _tag: "NothingAsked" })
  let presses = 0
  return {
    signInProgress: () =>
      signInProgressOf(answer(), setupNow()?.agents.find(({ name }) => name === agent())?.state),
    signIn: () => {
      presses += 1
      const thisPress = presses
      /** A new press stops the old sign-in, so the old answer says nothing about the new one. */
      const setAnswerOfThisPress = (newAnswer: SignInAnswer) => {
        if (thisPress === presses) setAnswer(newAnswer)
      }
      setAnswer({ _tag: "WaitingForTheAnswer" })
      void askDaemon(
        Effect.matchCause(daemon["computerSetup.signIn"]({ agent: agent() }), {
          onSuccess: () => setAnswerOfThisPress({ _tag: "SignedIn" }),
          onFailure: (cause) =>
            setAnswerOfThisPress({
              _tag: "Failed",
              reason: daemonErrorMessage(Cause.squash(cause)),
            }),
        }),
      )
    },
  }
}
