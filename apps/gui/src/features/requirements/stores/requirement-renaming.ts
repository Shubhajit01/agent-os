import {
  type ProjectId,
  type Requirement,
  type RequirementName,
  requirementDisplayName,
  requirementNumberText,
} from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { renamedRequirement } from "../utils/expected-requirements.ts"

/** Where "Rename" of one requirement is. */
export type RenamingState = "NotRenaming" | "WritingTheName"

export interface RequirementRenaming {
  readonly renamingState: Accessor<RenamingState>
  readonly nameText: Accessor<string>
  readonly writeNameText: (text: string) => void
  /** Starts from the name that people see now. */
  readonly startRenaming: () => void
  readonly stopRenaming: () => void
  /**
   * `requirement.rename`. The text, the chat and the status of the requirement stay. The new name
   * shows at once.
   */
  readonly saveName: () => void
}

/** The name of one requirement while the user changes it. */
export function createRequirementRenaming(
  project: ProjectId,
  requirement: Accessor<Requirement>,
): RequirementRenaming {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  const [nameText, setNameText] = createSignal("")
  const [renamingState, setRenamingState] = createSignal<RenamingState>("NotRenaming")
  const saveName = () => {
    const name = nameText().trim() as RequirementName
    if (name === "") return
    const renamed = requirement()
    setRenamingState("NotRenaming")
    changeAtOnce({
      expectedChanges: renamedRequirement(project, renamed.id, name),
      save: daemon["requirement.rename"]({ project, requirement: renamed.id, name }),
      whenNotSaved: showNoticeWhenNotSaved(
        `"${name}" was not saved as the name of ${requirementNumberText(renamed)}`,
      ),
    })
  }
  return {
    renamingState,
    nameText,
    writeNameText: setNameText,
    startRenaming: () => {
      setNameText(requirementDisplayName(requirement()))
      setRenamingState("WritingTheName")
    },
    stopRenaming: () => setRenamingState("NotRenaming"),
    saveName,
  }
}
