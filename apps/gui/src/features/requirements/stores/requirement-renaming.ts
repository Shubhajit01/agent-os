import {
  type ProjectId,
  type Requirement,
  type RequirementName,
  requirementDisplayName,
} from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { renamedRequirement } from "../utils/expected-requirements.ts"

/** Where "Rename" of one requirement is. */
export type RenamingState =
  | { readonly _tag: "NotRenaming" }
  | { readonly _tag: "WritingTheName" }
  | { readonly _tag: "RenameFailed"; readonly reason: string }

export interface RequirementRenaming {
  readonly renamingState: Accessor<RenamingState>
  readonly nameText: Accessor<string>
  readonly writeNameText: (text: string) => void
  /** Starts from the name that people see now. */
  readonly startRenaming: () => void
  readonly stopRenaming: () => void
  /**
   * `requirement.rename`. The text, the chat and the status of the requirement stay. The new name
   * shows at once. When it was not saved, the dialog is back with the reason.
   */
  readonly saveName: () => void
}

/** The name of one requirement while the user changes it. */
export function createRequirementRenaming(
  project: ProjectId,
  requirement: Accessor<Requirement>,
): RequirementRenaming {
  const { daemon, changeAtOnce } = createInstantChanges()
  const [nameText, setNameText] = createSignal("")
  const [renamingState, setRenamingState] = createSignal<RenamingState>({ _tag: "NotRenaming" })
  const saveName = () => {
    const name = nameText().trim() as RequirementName
    if (name === "") return
    const { id } = requirement()
    setRenamingState({ _tag: "NotRenaming" })
    changeAtOnce({
      expectedChanges: renamedRequirement(project, id, name),
      save: daemon["requirement.rename"]({ project, requirement: id, name }),
      whenNotSaved: (reason) => {
        setNameText(name)
        setRenamingState({ _tag: "RenameFailed", reason })
      },
    })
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
    saveName,
  }
}
