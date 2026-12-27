import { AGENT_PRESETS, type AgentName } from "@agent-os/domain"
import { Cause, Effect } from "effect"
import { type Accessor, createMemo, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"
import { daemonErrorCodeIs } from "./daemon-error-code.ts"

/** The adapter that Agent OS offers to install for an agent preset. */
export interface AdapterToInstall {
  readonly agent: AgentName
  readonly npmPackage: string
}

/** Where the offer to install a missing agent adapter is. */
export type AdapterInstallState =
  | { readonly _tag: "NothingToInstall" }
  | { readonly _tag: "WaitingForYes"; readonly adapter: AdapterToInstall }
  | { readonly _tag: "Installing"; readonly adapter: AdapterToInstall }
  | { readonly _tag: "InstallFailed"; readonly adapter: AdapterToInstall; readonly reason: string }

export interface AdapterInstall {
  readonly installState: Accessor<AdapterInstallState>
  /** `agent.add` said `AdapterNotInstalled`: ask the user before anything is installed. */
  readonly askToInstallAdapterOf: (agent: AgentName) => void
  /** The yes: `agent.add` with `installAdapter`, so the daemon installs it, then adds the agent. */
  readonly installAdapterAndAddAgent: () => void
  readonly dropTheOffer: () => void
}

/** The adapter that the offer is about, while it is open. */
export const adapterOfInstallState = (state: AdapterInstallState): AdapterToInstall | undefined =>
  state._tag === "NothingToInstall" ? undefined : state.adapter

/** The last state with an open offer, so that the dialog keeps its words while it fades out. */
export const createLastOpenOffer = (
  installState: Accessor<AdapterInstallState>,
): Accessor<AdapterInstallState> =>
  createMemo<AdapterInstallState>((lastOpenOffer) => {
    const state = installState()
    return adapterOfInstallState(state) === undefined ? (lastOpenOffer ?? state) : state
  })

/** The daemon's answer to `agent.add` for a preset whose ACP adapter is not installed. */
export const adapterIsNotInstalled = (error: unknown): boolean =>
  daemonErrorCodeIs(error, "AdapterNotInstalled")

/** The offer to install a missing ACP adapter. `onAgentAdded` runs after the install and the add. */
export function createAdapterInstall(onAgentAdded: () => void): AdapterInstall {
  const daemon = useDaemonClientForChanges()
  const [installState, setInstallState] = createSignal<AdapterInstallState>({
    _tag: "NothingToInstall",
  })
  const adapterOnOffer = () => adapterOfInstallState(installState())
  return {
    installState,
    askToInstallAdapterOf: (agent) =>
      setInstallState({
        _tag: "WaitingForYes",
        adapter: { agent, npmPackage: AGENT_PRESETS[agent]?.npmPackage ?? agent },
      }),
    installAdapterAndAddAgent: () => {
      const adapter = adapterOnOffer()
      if (adapter === undefined || installState()._tag === "Installing") return
      setInstallState({ _tag: "Installing", adapter })
      void askDaemon(
        Effect.matchCause(daemon["agent.add"]({ name: adapter.agent, installAdapter: true }), {
          onSuccess: () => {
            setInstallState({ _tag: "NothingToInstall" })
            onAgentAdded()
          },
          onFailure: (cause) =>
            setInstallState({
              _tag: "InstallFailed",
              adapter,
              reason: daemonErrorMessage(Cause.squash(cause)),
            }),
        }),
      )
    },
    dropTheOffer: () => {
      if (installState()._tag !== "Installing") setInstallState({ _tag: "NothingToInstall" })
    },
  }
}
