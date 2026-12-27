import {
  type ProjectId,
  type Requirement,
  type RequirementName,
  requirementDisplayName,
} from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where "Rename" of one requirement is. */
export type RenamingState =
  | { readonly _tag: "NotRenaming" }
  | { readonly _tag: "WritingTheName" }
  | { readonly _tag: "SavingTheName" }
  | { readonly _tag: "RenameFailed"; readonly reason: string }

export interface RequirementRenaming {
  readonly renamingState: Accessor<RenamingState>
  readonly nameText: Accessor<string>
  readonly writeNameText: (text: string) => void
  /** Starts from the name that people see now. */
  readonly startRenaming: () => void
  readonly stopRenaming: () => void
  /** `requirement.rename`. The text, the chat and the status of the requirement stay. */
  readonly saveName: () => void
}

/** The name of one requirement while the user changes it. */
export function createRequirementRenaming(
  project: ProjectId,
  requirement: Accessor<Requirement>,
): RequirementRenaming {
  const daemon = useDaemonClientForChanges()
  const [nameText, setNameText] = createSignal("")
  const [renamingState, setRenamingState] = createSignal<RenamingState>({ _tag: "NotRenaming" })
  const saveName = async () => {
    const name = nameText().trim()
    if (name === "" || renamingState()._tag === "SavingTheName") return
    setRenamingState({ _tag: "SavingTheName" })
    try {
      await askDaemon(
        daemon["requirement.rename"]({
          project,
          requirement: requirement().id,
          name: name as RequirementName,
        }),
      )
      setRenamingState({ _tag: "NotRenaming" })
    } catch (error) {
      setRenamingState({ _tag: "RenameFailed", reason: daemonErrorMessage(error) })
    }
  }
  return {
    renamingState,
    nameText,
    writeNameText: setNameText,
    startRenaming: () => {
      setNameText(requirementDisplayName(requirement()))
      setRenamingState({ _tag: "WritingTheName" })
    },
    stopRenaming: () => setRenamingState({ _tag: "NotRenaming" }),
    saveName: () => void saveName(),
  }
}
