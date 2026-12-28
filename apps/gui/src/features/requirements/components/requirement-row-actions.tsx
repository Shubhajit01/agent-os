import { requirementDisplayName } from "@agent-os/domain"
import { ActionsMenu, type MenuAction } from "@/ui/actions-menu.tsx"
import { createDraftDiscarding } from "../stores/draft-discarding.ts"
import { createRequirementRenaming } from "../stores/requirement-renaming.ts"
import type { RequirementRow } from "../utils/requirement-groups.ts"
import { DiscardDraftDialog } from "./discard-draft-dialog.tsx"
import { RenameRequirementDialog } from "./rename-requirement-dialog.tsx"

/** At the end of a requirement's row: "Rename", and "Discard draft" while it is a draft. */
export function RequirementRowActions(props: { row: RequirementRow }) {
  const renaming = createRequirementRenaming(props.row.project.id, () => props.row.requirement)
  const discarding = createDraftDiscarding(props.row.project.id, () => props.row.requirement)
  const name = () => requirementDisplayName(props.row.requirement)
  const actions = (): ReadonlyArray<MenuAction> => [
    { name: "Rename", run: () => renaming.startRenaming() },
    ...(props.row.requirement.status === "draft"
      ? [{ name: "Discard draft", danger: true, run: () => discarding.askToDiscard() }]
      : []),
  ]
  return (
    <div class="pr-2">
      <ActionsMenu label={`Actions of ${name()}`} actions={actions()} />
      <RenameRequirementDialog renaming={renaming} />
      <DiscardDraftDialog requirementName={name()} discarding={discarding} />
    </div>
  )
}
