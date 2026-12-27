import type { AgentName } from "@agent-os/domain"
import type { SetupChoices } from "@agent-os/protocol"
import { Cause, Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Whether the daemon took the user's last press. The install itself shows in `computerSetup.watch`. */
export type SetupRequestState =
  | { readonly _tag: "NothingAsked" }
  | { readonly _tag: "Asking" }
  | { readonly _tag: "Refused"; readonly reason: string }

export interface SetupInstall {
  readonly requestState: Accessor<SetupRequestState>
  /** The press of "Install": the user's yes to everything that the page lists. */
  readonly install: (choices: SetupChoices, desktopAlertsAreOn: boolean) => void
  /** Tries a failed agent again, or signs in to one that has no login. */
  readonly makeAgentReady: (agent: AgentName) => void
  readonly stop: () => void
}

/** What the Setup page asks the daemon to do. */
export function createSetupInstall(): SetupInstall {
  const daemon = useDaemonClientForChanges()
  const [requestState, setRequestState] = createSignal<SetupRequestState>({ _tag: "NothingAsked" })
  const ask = (request: Effect.Effect<unknown, unknown>) => {
    setRequestState({ _tag: "Asking" })
    void askDaemon(
      Effect.matchCause(request, {
        onSuccess: () => setRequestState({ _tag: "NothingAsked" }),
        onFailure: (cause) =>
          setRequestState({ _tag: "Refused", reason: daemonErrorMessage(Cause.squash(cause)) }),
      }),
    )
  }
  return {
    requestState,
    install: (choices, desktopAlertsAreOn) =>
      ask(
        Effect.andThen(
          daemon["settings.set"]({
            key: "alerts.desktop",
            value: desktopAlertsAreOn ? "on" : "off",
          }),
          daemon["computerSetup.install"](choices),
        ),
      ),
    makeAgentReady: (agent) => ask(daemon["computerSetup.install"]({ agents: [agent] })),
    stop: () => ask(daemon["computerSetup.stopInstall"]()),
  }
}
