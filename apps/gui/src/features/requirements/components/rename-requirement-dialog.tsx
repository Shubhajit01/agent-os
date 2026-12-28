import { Button } from "@/ui/button.tsx"
import { Dialog, DialogActions, DialogHeader } from "@/ui/dialog.tsx"
import { Field, FieldLabel } from "@/ui/field.tsx"
import { Input } from "@/ui/input.tsx"
import type { RequirementRenaming } from "../stores/requirement-renaming.ts"

/** Another name for a requirement. Open while the user writes it. */
export function RenameRequirementDialog(props: { renaming: RequirementRenaming }) {
  return (
    <Dialog
      open={props.renaming.renamingState() === "WritingTheName"}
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
        <Field>
          <FieldLabel>Name</FieldLabel>
          <Input
            value={props.renaming.nameText()}
            onValueChange={(text) => props.renaming.writeNameText(text)}
            onFocus={(event) => event.currentTarget.select()}
          />
        </Field>
        <DialogActions>
          <Button variant="quiet" onClick={() => props.renaming.stopRenaming()}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={props.renaming.nameText().trim() === ""}
          >
            Rename
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
