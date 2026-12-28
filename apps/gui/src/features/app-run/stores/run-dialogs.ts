import { type Accessor, createSignal } from "solid-js"

export type OpenRunDialog = "None" | "ConfirmRun" | "Output"

export interface RunDialogs {
  readonly openDialog: Accessor<OpenRunDialog>
  readonly open: (dialog: Exclude<OpenRunDialog, "None">) => void
  readonly close: () => void
}

/** Which dialog of the Run button is open. */
export function createRunDialogs(): RunDialogs {
  const [openDialog, setOpenDialog] = createSignal<OpenRunDialog>("None")
  return {
    openDialog,
    open: (dialog) => setOpenDialog(dialog),
    close: () => setOpenDialog("None"),
  }
}
