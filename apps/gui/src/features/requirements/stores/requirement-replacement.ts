import type { AgentEffortLimit, ProjectId, RequirementId, RequirementText } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"
import { effortLimitField } from "../utils/requirement-effort-choices.ts"

/** Where "Say what should change" is. */
export type ReplacementState =
  | { readonly _tag: "WritingTheChange" }
  | { readonly _tag: "AddingTheReplacement" }
  | { readonly _tag: "ReplacementFailed"; readonly reason: string }

export interface RequirementReplacement {
  readonly changeText: Accessor<string>
  readonly writeChangeText: (text: string) => void
  /**
   * The highest effort of the new draft. Until the user chooses, the effort of the requirement it
   * replaces. `undefined`: the agent's limit from Settings.
   */
  readonly effortLimit: Accessor<AgentEffortLimit | undefined>
  readonly chooseEffortLimit: (effortLimit: AgentEffortLimit | undefined) => void
  readonly replacementState: Accessor<ReplacementState>
  /** `requirement.change`: a new draft that replaces this requirement when the user locks it. */
  readonly addReplacement: () => void
}

type EffortChoice =
  | { readonly _tag: "SameAsTheOldRequirement" }
  | { readonly _tag: "Chosen"; readonly effortLimit: AgentEffortLimit | undefined }

/**
 * The box that changes a locked requirement (a requirement never changes after the lock). The new
 * draft goes to `openReplacement` with the change text, which becomes its first chat message.
 */
export function createRequirementReplacement(
  project: ProjectId,
  id: RequirementId,
  effortLimitOfTheOldRequirement: Accessor<AgentEffortLimit | undefined>,
  openReplacement: (replacement: RequirementId, firstMessage: string) => void,
): RequirementReplacement {
  const daemon = useDaemonClientForChanges()
  const [changeText, setChangeText] = createSignal("")
  const [effortChoice, setEffortChoice] = createSignal<EffortChoice>({
    _tag: "SameAsTheOldRequirement",
  })
  const effortLimit = () => {
    const choice = effortChoice()
    return choice._tag === "Chosen" ? choice.effortLimit : effortLimitOfTheOldRequirement()
  }
  const [replacementState, setReplacementState] = createSignal<ReplacementState>({
    _tag: "WritingTheChange",
  })
  const addReplacement = async () => {
    const text = changeText().trim()
    if (text === "" || replacementState()._tag === "AddingTheReplacement") return
    setReplacementState({ _tag: "AddingTheReplacement" })
    try {
      const replacement = await askDaemon(
        daemon["requirement.change"]({
          project,
          requirement: id,
          text: text as RequirementText,
          ...effortLimitField(effortLimit()),
        }),
      )
      setChangeText("")
      setReplacementState({ _tag: "WritingTheChange" })
      openReplacement(replacement.id, text)
    } catch (error) {
      setReplacementState({ _tag: "ReplacementFailed", reason: daemonErrorMessage(error) })
    }
  }
  return {
    changeText,
    writeChangeText: setChangeText,
    effortLimit,
    chooseEffortLimit: (chosen) => setEffortChoice({ _tag: "Chosen", effortLimit: chosen }),
    replacementState,
    addReplacement: () => void addReplacement(),
  }
}
