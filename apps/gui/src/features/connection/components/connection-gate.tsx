import { Match, type ParentProps, Switch } from "solid-js"
import { DaemonClientContext, useDaemonClient } from "@/lib/daemon-client.ts"
import { DaemonRestartContext } from "@/lib/daemon-restart.ts"
import { createKeptAnswers, KeptAnswersContext } from "@/lib/kept-answers.ts"
import { NoticeQueueContext } from "@/lib/notice-queue.ts"
import { createNoticeQueue } from "@/ui/notice-region.tsx"
import { thisBrowserPage } from "../api/this-browser-page.ts"
import { createConnectionStore } from "../stores/connection-store.ts"
import { FinishingSetupPage, SetupNeededPage } from "./setup-consent-pages.tsx"
import { ConnectionLostPage, RestartingPage, SignInNeededPage } from "./sign-in-pages.tsx"

function WithKeptAnswers(props: ParentProps) {
  const keptAnswers = createKeptAnswers(useDaemonClient())
  return <KeptAnswersContext value={keptAnswers}>{props.children}</KeptAnswersContext>
}

function WithNotices(props: ParentProps) {
  return <NoticeQueueContext value={createNoticeQueue()}>{props.children}</NoticeQueueContext>
}

/** Shows its children with the daemon client once connected; else what the user must do. */
export function ConnectionGate(props: ParentProps<{ whileConnecting: Element | null }>) {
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
    <Switch fallback={props.whileConnecting}>
      <Match when={connected()}>
        {(state) => (
          <DaemonClientContext value={state().daemon}>
            <WithKeptAnswers>
              <WithNotices>
                <DaemonRestartContext value={state().restartDaemon}>
                  {props.children}
                </DaemonRestartContext>
              </WithNotices>
            </WithKeptAnswers>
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
