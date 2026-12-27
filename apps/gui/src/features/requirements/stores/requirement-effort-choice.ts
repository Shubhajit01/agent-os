import type { AgentEffortLimit, ProjectId, Requirement } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/** Where the effort choice of one requirement is. */
export type EffortChoiceState =
  | { readonly _tag: "Chosen" }
  | { readonly _tag: "SavingTheChoice" }
  | { readonly _tag: "SaveFailed"; readonly reason: string }

export interface RequirementEffortChoice {
  readonly effortChoiceState: Accessor<EffortChoiceState>
  /**
   * `requirement.changeEffortLimit`; `undefined` is the agent's limit again. The next chat turn,
   * plan or task attempt of the requirement uses it.
   */
  readonly chooseEffortLimit: (effortLimit: AgentEffortLimit | undefined) => void
}

/** The highest reasoning effort of one requirement, as the user chooses it. */
export function createRequirementEffortChoice(
  project: ProjectId,
  requirement: Accessor<Requirement>,
): RequirementEffortChoice {
  const daemon = useDaemonClient()
  const [effortChoiceState, setEffortChoiceState] = createSignal<EffortChoiceState>({
    _tag: "Chosen",
  })
  const chooseEffortLimit = async (effortLimit: AgentEffortLimit | undefined) => {
    setEffortChoiceState({ _tag: "SavingTheChoice" })
    try {
      await askDaemon(
        daemon["requirement.changeEffortLimit"](
          effortLimit === undefined
            ? { project, requirement: requirement().id }
            : { project, requirement: requirement().id, effortLimit },
        ),
      )
      setEffortChoiceState({ _tag: "Chosen" })
    } catch (error) {
      setEffortChoiceState({ _tag: "SaveFailed", reason: daemonErrorMessage(error) })
    }
  }
  return {
    effortChoiceState,
    chooseEffortLimit: (effortLimit) => void chooseEffortLimit(effortLimit),
  }
}
