import type {
  AgentName,
  DesktopAlertsChoice,
  DeviceSettings,
  MergeMode,
  ProjectAppearance,
  ProjectId,
  SettingKey,
} from "@agent-os/domain"
import { Effect } from "effect"
import { type Accessor, createSignal } from "solid-js"
import {
  type AdapterInstall,
  adapterIsNotInstalled,
  createAdapterInstall,
} from "@/lib/adapter-install.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonRestart } from "@/lib/daemon-restart.ts"

/** The settings as the page loaded them, and after how many of its own saved changes. */
export interface SavedSettings {
  readonly settings: DeviceSettings
  readonly loadedAfterSavedChanges: number
}

/** A value the user chose: shown until the page loads after `savedAsChange` (Infinity: saving). */
interface ChosenSetting {
  readonly value: DeviceSettings[SettingKey]
  readonly savedAsChange: number
}

/** Where the user's last change on the Settings page is. */
export type SettingsChangeState =
  | { readonly _tag: "NothingToSave" }
  | { readonly _tag: "Saving" }
  | { readonly _tag: "SaveFailed"; readonly reason: string }

export interface SettingsChange {
  readonly changeState: Accessor<SettingsChangeState>
  /** Counts the saved changes: most do not send a `daemon.watch` event, so the page reloads on it. */
  readonly savedChangeCount: Accessor<number>
  /**
   * The value a setting shows: the one the user just chose while it is saved and until the page
   * has loaded again after the save, else the loaded one. A failed save shows the loaded one again.
   */
  readonly shownSetting: <Key extends SettingKey>(
    key: Key,
    loaded: SavedSettings,
  ) => DeviceSettings[Key]
  readonly setAgentsAtOnce: (count: number) => void
  readonly setMergeMode: (mode: MergeMode) => void
  readonly setDesktopAlerts: (choice: Exclude<DesktopAlertsChoice, "notChosen">) => void
  /** Adds claude or codex; a missing ACP adapter opens the offer in `adapterInstall`. */
  readonly addPresetAgent: (name: AgentName) => void
  readonly adapterInstall: AdapterInstall
  readonly removeAgent: (name: AgentName) => void
  readonly disconnectForge: () => void
  readonly forgetProject: (project: ProjectId) => void
  readonly setProjectAppearance: (project: ProjectId, appearance: ProjectAppearance) => void
  /** `daemon.shutdown`: the daemon stops after its reply, and the page then shows "Agent OS stopped". */
  readonly stopAgentOs: () => void
  /**
   * `daemon.restartInNewProcess`: the page shows "Restarting Agent OS", then loads again from the
   * new daemon process, at the same address.
   */
  readonly restartAgentOs: () => void
}

/** Every change the Settings page makes, one at a time. */
export function createSettingsChange(): SettingsChange {
  const daemon = useDaemonClient()
  const restartDaemon = useDaemonRestart()
  const [changeState, setChangeState] = createSignal<SettingsChangeState>({
    _tag: "NothingToSave",
  })
  const [savedChangeCount, setSavedChangeCount] = createSignal(0)
  const adapterInstall = createAdapterInstall(() => setSavedChangeCount((count) => count + 1))
  const [chosenSettings, setChosenSettings] = createSignal<ReadonlyMap<SettingKey, ChosenSetting>>(
    new Map(),
  )
  let savesRunning = 0
  const save = (
    request: Effect.Effect<unknown, unknown>,
    after: { onSaved?: (savedChangeCount: number) => void; onFailure?: () => void } = {},
  ) => {
    savesRunning += 1
    setChangeState({ _tag: "Saving" })
    void askDaemon(
      Effect.match(request, {
        onSuccess: () => {
          savesRunning -= 1
          const count = savedChangeCount() + 1
          after.onSaved?.(count)
          setSavedChangeCount(count)
          if (savesRunning === 0) setChangeState({ _tag: "NothingToSave" })
        },
        onFailure: (error) => {
          savesRunning -= 1
          after.onFailure?.()
          setChangeState({ _tag: "SaveFailed", reason: daemonErrorMessage(error) })
        },
      }),
    )
  }
  const updateChosenSetting = (
    key: SettingKey,
    update: (chosen: ChosenSetting | undefined) => ChosenSetting | undefined,
  ) =>
    setChosenSettings((all) => {
      const next = new Map(all)
      const updated = update(all.get(key))
      if (updated === undefined) next.delete(key)
      else next.set(key, updated)
      return next
    })
  const saveSetting = <Key extends SettingKey>(key: Key, value: DeviceSettings[Key]) => {
    const thisSave: ChosenSetting = { value, savedAsChange: Number.POSITIVE_INFINITY }
    updateChosenSetting(key, () => thisSave)
    const isThisSave = (chosen: ChosenSetting | undefined) => chosen?.value === thisSave.value
    save(daemon["settings.set"]({ key, value: String(value) }), {
      onSaved: (count) =>
        updateChosenSetting(key, (chosen) =>
          isThisSave(chosen) ? { value, savedAsChange: count } : chosen,
        ),
      onFailure: () =>
        updateChosenSetting(key, (chosen) => (isThisSave(chosen) ? undefined : chosen)),
    })
  }
  return {
    changeState,
    savedChangeCount,
    shownSetting: <Key extends SettingKey>(key: Key, loaded: SavedSettings) => {
      const chosen = chosenSettings().get(key)
      return chosen !== undefined && loaded.loadedAfterSavedChanges < chosen.savedAsChange
        ? (chosen.value as DeviceSettings[Key])
        : loaded.settings[key]
    },
    setAgentsAtOnce: (count) => saveSetting("execution.parallel", count),
    setMergeMode: (mode) => saveSetting("review.merge", mode),
    setDesktopAlerts: (choice) => saveSetting("alerts.desktop", choice),
    addPresetAgent: (name) =>
      save(
        daemon["agent.add"]({ name }).pipe(
          Effect.catchIf(adapterIsNotInstalled, () =>
            Effect.sync(() => adapterInstall.askToInstallAdapterOf(name)),
          ),
        ),
      ),
    adapterInstall,
    removeAgent: (name) => save(daemon["agent.remove"]({ name })),
    disconnectForge: () => save(daemon["forge.disconnect"]()),
    forgetProject: (project) => save(daemon["project.forget"]({ id: project })),
    setProjectAppearance: (project, appearance) =>
      save(daemon["project.setAppearance"]({ project, appearance })),
    stopAgentOs: () => save(daemon["daemon.shutdown"]()),
    restartAgentOs: restartDaemon,
  }
}
