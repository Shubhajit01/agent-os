import { type Accessor, createSignal } from "solid-js"

export interface LogDialogOpening {
  readonly isOpen: Accessor<boolean>
  readonly show: () => void
  readonly hide: () => void
}

/** Whether the dialog with the logs shows. */
export function createLogDialogOpening(): LogDialogOpening {
  const [isOpen, setIsOpen] = createSignal(false)
  return { isOpen, show: () => setIsOpen(true), hide: () => setIsOpen(false) }
}
