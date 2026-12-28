import { Button } from "@/ui/button.tsx"
import { Dialog, DialogActions, DialogDescription, DialogHeader } from "@/ui/dialog.tsx"
import type { DraftDiscarding } from "../stores/draft-discarding.ts"

/** Asks before a draft and its chat go away. */
export function DiscardDraftDialog(props: {
  requirementName: string
  discarding: DraftDiscarding
}) {
  return (
    <Dialog
      open={props.discarding.discardingState() === "WaitingForYes"}
      onClose={() => props.discarding.keepDraft()}
    >
      <DialogHeader title="Discard this draft?" />
      <div class="flex flex-col gap-2">
        <p class="truncate text-sm font-medium">{props.requirementName}</p>
        <DialogDescription>
          The draft and its chat leave your lists, and you cannot bring them back.
        </DialogDescription>
      </div>
      <DialogActions>
        <Button variant="outline" onClick={() => props.discarding.keepDraft()}>
          Keep it
        </Button>
        <Button variant="danger" onClick={() => props.discarding.discardDraft()}>
          Discard draft
        </Button>
      </DialogActions>
    </Dialog>
  )
}
