import type { AgentEffortLimit, AgentModelChoice, ProjectId, Requirement } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where the last model or effort choice of one requirement is. */
export type ModelSettingsChoiceState =
  { readonly _tag: "Chosen" } | { readonly _tag: "SaveFailed"; readonly reason: string }

export interface RequirementModelSettingsChoice {
  readonly modelSettingsChoiceState: Accessor<ModelSettingsChoiceState>
  /**
   * `requirement.changeModelChoice`; `undefined` is the agent's model setting again. The next chat
   * turn, plan or task attempt of the requirement uses it.
   */
  readonly chooseModelChoice: (modelChoice: AgentModelChoice | undefined) => void
  /** `requirement.changeEffortLimit`; the same, for the highest reasoning effort. */
  readonly chooseEffortLimit: (effortLimit: AgentEffortLimit | undefined) => void
}

/** The model and highest reasoning effort of one requirement, as the user chooses them. */
export function createRequirementModelSettingsChoice(
  project: ProjectId,
  requirement: Accessor<Requirement>,
): RequirementModelSettingsChoice {
  const daemon = useDaemonClientForChanges()
  const [modelSettingsChoiceState, setModelSettingsChoiceState] =
    createSignal<ModelSettingsChoiceState>({ _tag: "Chosen" })
  const save = async (change: () => Promise<unknown>) => {
    try {
      await change()
      setModelSettingsChoiceState({ _tag: "Chosen" })
    } catch (error) {
      setModelSettingsChoiceState({ _tag: "SaveFailed", reason: daemonErrorMessage(error) })
    }
  }
  const ofTheRequirement = () => ({ project, requirement: requirement().id })
  return {
    modelSettingsChoiceState,
    chooseModelChoice: (modelChoice) =>
      void save(() =>
        askDaemon(
          daemon["requirement.changeModelChoice"](
            modelChoice === undefined ? ofTheRequirement() : { ...ofTheRequirement(), modelChoice },
          ),
        ),
      ),
    chooseEffortLimit: (effortLimit) =>
      void save(() =>
        askDaemon(
          daemon["requirement.changeEffortLimit"](
            effortLimit === undefined ? ofTheRequirement() : { ...ofTheRequirement(), effortLimit },
          ),
        ),
      ),
  }
}
