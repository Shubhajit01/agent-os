import type {
  AgentModelSettings,
  AgentName,
  DeviceSettings,
  ProjectCommand,
  ProjectCommands,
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
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonRestart } from "@/lib/daemon-restart.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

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
   * `settings.set`. The promise ends once the daemon saved it: then `reloadAfterSave` loads the
   * page again. A failed save sets `SaveFailed` and the promise ends with `false`.
   */
  readonly saveSetting: <Key extends SettingKey>(
    key: Key,
    value: DeviceSettings[Key],
  ) => Promise<boolean>
  /** Loads the page again after a change that `daemon.watch` does not report. */
  readonly reloadAfterSave: () => void
  /** Adds claude or codex; a missing ACP adapter opens the offer in `adapterInstall`. */
  readonly addPresetAgent: (name: AgentName) => void
  readonly adapterInstall: AdapterInstall
  readonly removeAgent: (name: AgentName) => void
  /** `agent.changeModelSettings`: which model and highest effort the agent uses. */
  readonly saveModelSettings: (name: AgentName, modelSettings: AgentModelSettings) => void
  readonly disconnectForge: () => void
  readonly forgetProject: (project: ProjectId) => void
  /** `project.confirmCommands`: the user's yes to these install and check commands. */
  readonly confirmProjectCommands: (
    project: ProjectId,
    commands: ProjectCommands,
  ) => Promise<boolean>
  /** `project.confirmAppRunCommand`: the command of the Run button. */
  readonly confirmAppRunCommand: (project: ProjectId, command: ProjectCommand) => Promise<boolean>
  /** `project.forgetAppRunCommand`: back to the command that the project's files say. */
  readonly forgetAppRunCommand: (project: ProjectId) => Promise<boolean>
  /** `daemon.shutdown`: the daemon stops after its reply, and the page then shows "Agent OS stopped". */
  readonly stopAgentOs: () => void
  /**
   * `daemon.restartInNewProcess`: the page shows "Restarting Agent OS", then loads again from the
   * new daemon process, at the same address.
   */
  readonly restartAgentOs: () => void
}

/** Every change the Settings page makes. Changes can run together; `changeState` sums them up. */
export function createSettingsChange(): SettingsChange {
  const daemon = useDaemonClientForChanges()
  const restartDaemon = useDaemonRestart()
  const [changeState, setChangeState] = createSignal<SettingsChangeState>({
    _tag: "NothingToSave",
  })
  const [savedChangeCount, setSavedChangeCount] = createSignal(0)
  let savesRunning = 0
  let firstFailureWhileSaving: SettingsChangeState | undefined
  const startSaving = () => {
    if (savesRunning === 0) firstFailureWhileSaving = undefined
    savesRunning += 1
    setChangeState({ _tag: "Saving" })
  }
  const endSaving = (outcome: SettingsChangeState) => {
    savesRunning -= 1
    if (outcome._tag === "SaveFailed") firstFailureWhileSaving ??= outcome
    if (savesRunning === 0) setChangeState(firstFailureWhileSaving ?? outcome)
  }
  const reloadAfterSave = () => setSavedChangeCount((count) => count + 1)
  const adapterInstall = createAdapterInstall(reloadAfterSave)
  const save = (request: Effect.Effect<unknown, unknown>) => {
    startSaving()
    return askDaemon(
      Effect.match(request, {
        onSuccess: () => {
          endSaving({ _tag: "NothingToSave" })
          reloadAfterSave()
          return true
        },
        onFailure: (error) => {
          endSaving({ _tag: "SaveFailed", reason: daemonErrorMessage(error) })
          return false
        },
      }),
    )
  }
  const saveSetting = <Key extends SettingKey>(key: Key, value: DeviceSettings[Key]) => {
    startSaving()
    return askDaemon(
      Effect.match(daemon["settings.set"]({ key, value: String(value) }), {
        onSuccess: () => {
          endSaving({ _tag: "NothingToSave" })
          return true
        },
        onFailure: (error) => {
          endSaving({ _tag: "SaveFailed", reason: daemonErrorMessage(error) })
          return false
        },
      }),
    )
  }
  return {
    changeState,
    savedChangeCount,
    saveSetting,
    reloadAfterSave,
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
    saveModelSettings: (name, modelSettings) =>
      save(daemon["agent.changeModelSettings"]({ name, modelSettings })),
    disconnectForge: () => save(daemon["forge.disconnect"]()),
    forgetProject: (project) => save(daemon["project.forget"]({ id: project })),
    confirmProjectCommands: (project, commands) =>
      save(daemon["project.confirmCommands"]({ project, commands })),
    confirmAppRunCommand: (project, command) =>
      save(daemon["project.confirmAppRunCommand"]({ project, command })),
    forgetAppRunCommand: (project) => save(daemon["project.forgetAppRunCommand"]({ project })),
    stopAgentOs: () => save(daemon["daemon.shutdown"]()),
    restartAgentOs: restartDaemon,
  }
}
