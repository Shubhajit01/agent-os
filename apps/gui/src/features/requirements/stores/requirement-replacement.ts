import type { ProjectId, RequirementId, RequirementText } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"

/** Where "Say what should change" is. */
export type ReplacementState =
  | { readonly _tag: "WritingTheChange" }
  | { readonly _tag: "AddingTheReplacement" }
  | { readonly _tag: "ReplacementFailed"; readonly reason: string }

export interface RequirementReplacement {
  readonly changeText: Accessor<string>
  readonly writeChangeText: (text: string) => void
  readonly replacementState: Accessor<ReplacementState>
  /** `requirement.change`: a new draft that replaces this requirement when the user locks it. */
  readonly addReplacement: () => void
}

/**
 * The box that changes a locked requirement (a requirement never changes after the lock). The new
 * draft goes to `openReplacement` with the change text, which becomes its first chat message.
 */
export function createRequirementReplacement(
  project: ProjectId,
  id: RequirementId,
  openReplacement: (replacement: RequirementId, firstMessage: string) => void,
): RequirementReplacement {
  const daemon = useDaemonClient()
  const [changeText, setChangeText] = createSignal("")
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
    replacementState,
    addReplacement: () => void addReplacement(),
  }
}
