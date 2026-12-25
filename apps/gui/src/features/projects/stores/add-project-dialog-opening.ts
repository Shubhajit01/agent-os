import { type Accessor, createSignal } from "solid-js"

export interface AddProjectDialogOpening {
  readonly isOpen: Accessor<boolean>
  readonly show: () => void
  readonly hide: () => void
}

/** Whether the "Add a project" dialog shows. */
export function createAddProjectDialogOpening(): AddProjectDialogOpening {
  const [isOpen, setIsOpen] = createSignal(false)
  return { isOpen, show: () => setIsOpen(true), hide: () => setIsOpen(false) }
}
