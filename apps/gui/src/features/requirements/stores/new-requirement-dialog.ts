import { type Accessor, createSignal } from "solid-js"

/** The dialog with the box for a new requirement. */
export function createNewRequirementDialog(): {
  readonly isOpen: Accessor<boolean>
  readonly open: () => void
  readonly close: () => void
} {
  const [isOpen, setIsOpen] = createSignal(false)
  return { isOpen, open: () => setIsOpen(true), close: () => setIsOpen(false) }
}
