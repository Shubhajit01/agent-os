import type { AgentName, SetupPartState } from "@agent-os/domain"
import { Cause, Effect } from "effect"
import { type Accessor, createEffect, createSignal } from "solid-js"
import { useComputerSetup } from "@/lib/computer-setup.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/** Where the sign-in to the agent of the chat is, after the agent refused a message. */
export type AgentSignInState =
  | { readonly _tag: "WaitingForThePress" }
  /** The daemon got the press, but the setup does not show it yet. */
  | { readonly _tag: "AskingTheDaemon" }
  | { readonly _tag: "StartingTheSignIn" }
  | { readonly _tag: "WaitingForTheBrowser" }
  | { readonly _tag: "SignedIn" }
  | { readonly _tag: "Failed"; readonly reason: string }

/**
 * The next state when the setup of the computer shows `agent`. Right after the press, the setup can
 * still say `Ready` or `Failed` from an older look, so only a sign-in that was seen can end.
 */
export const signInStateAfterSetupChange = (
  now: AgentSignInState,
  agent: SetupPartState | undefined,
): AgentSignInState => {
  const isSigningIn = now._tag === "StartingTheSignIn" || now._tag === "WaitingForTheBrowser"
  if (!isSigningIn && now._tag !== "AskingTheDaemon") return now
  if (agent?._tag === "InProgress") {
    return agent.work._tag === "WaitingForUser"
      ? { _tag: "WaitingForTheBrowser" }
      : { _tag: "StartingTheSignIn" }
  }
  if (!isSigningIn) return now
  if (agent?._tag === "Ready") return { _tag: "SignedIn" }
  return agent?._tag === "Failed"
    ? { _tag: "Failed", reason: agent.reason }
    : { _tag: "WaitingForThePress" }
}

export interface AgentSignIn {
  readonly signInState: Accessor<AgentSignInState>
  readonly signIn: () => void
}

/** Signs in to `agent` through the setup of this computer, which opens the agent's page in the browser. */
export function createAgentSignIn(agent: Accessor<AgentName>): AgentSignIn {
  const daemon = useDaemonClient()
  const { setupNow } = useComputerSetup()
  const [signInState, setSignInState] = createSignal<AgentSignInState>({
    _tag: "WaitingForThePress",
  })
  createEffect(
    () => setupNow()?.agents.find(({ name }) => name === agent())?.state,
    (state) => {
      setSignInState((now) => signInStateAfterSetupChange(now, state))
    },
  )
  return {
    signInState,
    signIn: () => {
      setSignInState({ _tag: "AskingTheDaemon" })
      void askDaemon(
        daemon["computerSetup.install"]({ agents: [agent()] }).pipe(
          Effect.catchCause((cause) =>
            Effect.sync(() => {
              setSignInState({
                _tag: "Failed",
                reason: daemonErrorMessage(Cause.squash(cause)),
              })
            }),
          ),
        ),
      )
    },
  }
}
