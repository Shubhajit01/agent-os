import type {
  AgentModelSettings,
  AgentName,
  DeviceSettings,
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
import { agentListQuestion } from "@/lib/agent-list.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonRestart } from "@/lib/daemon-restart.ts"
import { type DaemonQuestion, useKeptAnswers } from "@/lib/kept-answers.ts"
import { projectOfSettingsQuestion } from "../api/project-of-settings.ts"
import { settingsOverviewQuestion } from "../api/settings-overview.ts"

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
  readonly setProjectAppearance: (project: ProjectId, appearance: ProjectAppearance) => void
  /** `daemon.shutdown`: the daemon stops after its reply, and the page then shows "Agent OS stopped". */
  readonly stopAgentOs: () => void
  /**
   * `daemon.restartInNewProcess`: the page shows "Restarting Agent OS", then loads again from the
   * new daemon process, at the same address.
   */
  readonly restartAgentOs: () => void
}

/** The answers that most changes on the Settings page make old. */
const SETTINGS_QUESTIONS = [settingsOverviewQuestion, agentListQuestion]

/** Every change the Settings page makes. Changes can run together; `changeState` sums them up. */
export function createSettingsChange(): SettingsChange {
  const daemon = useDaemonClient()
  const keptAnswers = useKeptAnswers()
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
  const forgetAnswersFromBeforeTheSave = (questions: ReadonlyArray<DaemonQuestion<unknown>>) => {
    for (const question of questions) keptAnswers.forget(question)
  }
  const adapterInstall = createAdapterInstall(() => {
    forgetAnswersFromBeforeTheSave(SETTINGS_QUESTIONS)
    reloadAfterSave()
  })
  const save = (
    request: Effect.Effect<unknown, unknown>,
    changedQuestions: ReadonlyArray<DaemonQuestion<unknown>> = SETTINGS_QUESTIONS,
  ) => {
    startSaving()
    void askDaemon(
      Effect.match(request, {
        onSuccess: () => {
          forgetAnswersFromBeforeTheSave(changedQuestions)
          endSaving({ _tag: "NothingToSave" })
          reloadAfterSave()
        },
        onFailure: (error) => endSaving({ _tag: "SaveFailed", reason: daemonErrorMessage(error) }),
      }),
    )
  }
  const saveSetting = <Key extends SettingKey>(key: Key, value: DeviceSettings[Key]) => {
    startSaving()
    return askDaemon(
      Effect.match(daemon["settings.set"]({ key, value: String(value) }), {
        onSuccess: () => {
          forgetAnswersFromBeforeTheSave(SETTINGS_QUESTIONS)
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
    forgetProject: (project) =>
      save(daemon["project.forget"]({ id: project }), [projectOfSettingsQuestion(project)]),
    setProjectAppearance: (project, appearance) =>
      save(daemon["project.setAppearance"]({ project, appearance }), [
        projectOfSettingsQuestion(project),
      ]),
    stopAgentOs: () => save(daemon["daemon.shutdown"]()),
    restartAgentOs: restartDaemon,
  }
}
