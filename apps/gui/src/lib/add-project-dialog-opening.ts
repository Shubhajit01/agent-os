import { computerIsReady } from "@agent-os/domain"
import { type Accessor, createContext, createSignal, useContext } from "solid-js"
import type { ComputerSetupWatch } from "./computer-setup.ts"

export interface AddProjectDialogOpening {
  readonly isOpen: Accessor<boolean>
  /** Opens the dialog, or Setup while this computer is not ready for a project. */
  readonly show: () => void
  readonly hide: () => void
}

/** Whether the "Add a project" dialog shows. It never opens before this computer is ready. */
export function createAddProjectDialogOpening(
  computerSetup: ComputerSetupWatch,
  goToSetup: () => void,
): AddProjectDialogOpening {
  const [isOpen, setIsOpen] = createSignal(false)
  const openWhenReady = async () => {
    if (computerIsReady(await computerSetup.waitForSetup())) setIsOpen(true)
    else goToSetup()
  }
  return { isOpen, show: () => void openWhenReady(), hide: () => setIsOpen(false) }
}

/** The one "Add a project" dialog of the app layout, so that every screen can open it. */
export const AddProjectDialogOpeningContext = createContext<AddProjectDialogOpening>()

/** Opens and closes the "Add a project" dialog. Only under the app layout, which provides it. */
export const useAddProjectDialogOpening = (): AddProjectDialogOpening =>
  useContext(AddProjectDialogOpeningContext)
