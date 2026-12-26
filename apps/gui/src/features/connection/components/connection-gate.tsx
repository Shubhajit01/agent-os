import { Match, type ParentProps, Switch } from "solid-js"
import { DaemonClientContext } from "@/lib/daemon-client.ts"
import { DaemonRestartContext } from "@/lib/daemon-restart.ts"
import { thisBrowserPage } from "../api/this-browser-page.ts"
import { createConnectionStore } from "../stores/connection-store.ts"
import { FinishingSetupPage, SetupNeededPage } from "./setup-consent-pages.tsx"
import { ConnectionLostPage, RestartingPage, SignInNeededPage } from "./sign-in-pages.tsx"

/** Shows its children with the daemon client once connected; else what the user must do. */
export function ConnectionGate(props: ParentProps) {
  const { connectionState } = createConnectionStore(thisBrowserPage())
  const connected = () => {
    const state = connectionState()
    return state._tag === "Connected" ? state : undefined
  }
  const setupNeeded = () => {
    const state = connectionState()
    return state._tag === "SetupNeeded" ? state : undefined
  }
  return (
    <Switch fallback={<main class="min-h-screen" aria-busy="true" />}>
      <Match when={connected()}>
        {(state) => (
          <DaemonClientContext value={state().daemon}>
            <DaemonRestartContext value={state().restartDaemon}>
              {props.children}
            </DaemonRestartContext>
          </DaemonClientContext>
        )}
      </Match>
      <Match when={setupNeeded()}>
        {(state) => (
          <SetupNeededPage status={state().status} onAccept={() => state().acceptSetup()} />
        )}
      </Match>
      <Match when={connectionState()._tag === "FinishingSetup"}>
        <FinishingSetupPage />
      </Match>
      <Match when={connectionState()._tag === "Restarting"}>
        <RestartingPage />
      </Match>
      <Match when={connectionState()._tag === "SignInNeeded"}>
        <SignInNeededPage />
      </Match>
      <Match when={connectionState()._tag === "ConnectionLost"}>
        <ConnectionLostPage />
      </Match>
    </Switch>
  )
}
