import { Show } from "solid-js"
import { Button } from "@/ui/button.tsx"
import { Dialog, DialogActions, DialogHeader } from "@/ui/dialog.tsx"
import { Field, FieldError, FieldLabel } from "@/ui/field.tsx"
import { Input } from "@/ui/input.tsx"
import type { RequirementRenaming } from "../stores/requirement-renaming.ts"

/** Another name for a requirement. Open while the user writes it. */
export function RenameRequirementDialog(props: { renaming: RequirementRenaming }) {
  const state = () => props.renaming.renamingState()
  const failureReason = () => {
    const current = state()
    return current._tag === "RenameFailed" ? current.reason : undefined
  }
  return (
    <Dialog
      open={state()._tag !== "NotRenaming"}
      onClose={() => props.renaming.stopRenaming()}
      initialFocus="input"
    >
      <form
        class="contents"
        onSubmit={(event) => {
          event.preventDefault()
          props.renaming.saveName()
        }}
      >
        <DialogHeader title="Rename requirement" />
        <Field invalid={failureReason() !== undefined}>
          <FieldLabel>Name</FieldLabel>
          <Input
            value={props.renaming.nameText()}
            onValueChange={(text) => props.renaming.writeNameText(text)}
            onFocus={(event) => event.currentTarget.select()}
          />
          <Show when={failureReason()}>
            {(reason) => <FieldError>Not renamed: {reason()}</FieldError>}
          </Show>
        </Field>
        <DialogActions>
          <Button variant="quiet" onClick={() => props.renaming.stopRenaming()}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            busy={state()._tag === "SavingTheName"}
            disabled={props.renaming.nameText().trim() === ""}
          >
            Rename
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
