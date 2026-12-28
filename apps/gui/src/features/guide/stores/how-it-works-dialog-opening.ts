import { type Accessor, createSignal } from "solid-js"

export interface HowItWorksDialogOpening {
  readonly isOpen: Accessor<boolean>
  readonly show: () => void
  readonly hide: () => void
}

/** Whether the dialog that explains Agent OS shows. */
export function createHowItWorksDialogOpening(): HowItWorksDialogOpening {
  const [isOpen, setIsOpen] = createSignal(false)
  return { isOpen, show: () => setIsOpen(true), hide: () => setIsOpen(false) }
}
