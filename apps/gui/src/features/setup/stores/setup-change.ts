import type { AgentName, DesktopAlertsChoice } from "@agent-os/domain"
import type { ForgeTarget } from "@agent-os/protocol"
import { Cause, Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import {
  type AdapterInstall,
  adapterIsNotInstalled,
  createAdapterInstall,
} from "@/lib/adapter-install.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/** Where the user's last setup step is. */
export type SetupChangeState =
  | { readonly _tag: "WaitingForTheUser" }
  | { readonly _tag: "Saving" }
  | { readonly _tag: "SaveFailed"; readonly reason: string }

export interface SetupChange {
  readonly changeState: Accessor<SetupChangeState>
  /** Counts the saved steps: `forge.setup`, `agent.add` and `settings.set` send no `daemon.watch` event. */
  readonly savedChangeCount: Accessor<number>
  readonly connectForge: (target: ForgeTarget) => void
  /** Adds claude or codex; a missing ACP adapter opens the offer in `adapterInstall`. */
  readonly addPresetAgent: (name: AgentName) => void
  readonly adapterInstall: AdapterInstall
  readonly chooseDesktopAlerts: (choice: Exclude<DesktopAlertsChoice, "notChosen">) => void
}

/** The steps the Setup page saves, one at a time. */
export function createSetupChange(): SetupChange {
  const daemon = useDaemonClient()
  const [changeState, setChangeState] = createSignal<SetupChangeState>({
    _tag: "WaitingForTheUser",
  })
  const [savedChangeCount, setSavedChangeCount] = createSignal(0)
  const adapterInstall = createAdapterInstall(() => setSavedChangeCount((count) => count + 1))
  const save = (request: Effect.Effect<unknown, unknown>) => {
    if (changeState()._tag === "Saving") return
    setChangeState({ _tag: "Saving" })
    void askDaemon(
      Effect.matchCause(request, {
        onSuccess: () => {
          setChangeState({ _tag: "WaitingForTheUser" })
          setSavedChangeCount((count) => count + 1)
        },
        onFailure: (cause) =>
          setChangeState({ _tag: "SaveFailed", reason: daemonErrorMessage(Cause.squash(cause)) }),
      }),
    )
  }
  return {
    changeState,
    savedChangeCount,
    connectForge: (target) => save(daemon["forge.setup"]({ provider: "gitea", target })),
    addPresetAgent: (name) =>
      save(
        daemon["agent.add"]({ name }).pipe(
          Effect.catchIf(adapterIsNotInstalled, () =>
            Effect.sync(() => adapterInstall.askToInstallAdapterOf(name)),
          ),
        ),
      ),
    adapterInstall,
    chooseDesktopAlerts: (choice) =>
      save(daemon["settings.set"]({ key: "alerts.desktop", value: choice })),
  }
}
