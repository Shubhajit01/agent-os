import { type Accessor, createContext, createSignal, useContext } from "solid-js"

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

/** The one "Add a project" dialog of the app layout, so that every screen can open it. */
export const AddProjectDialogOpeningContext = createContext<AddProjectDialogOpening>()

/** Opens and closes the "Add a project" dialog. Only under the app layout, which provides it. */
export const useAddProjectDialogOpening = (): AddProjectDialogOpening =>
  useContext(AddProjectDialogOpeningContext)
