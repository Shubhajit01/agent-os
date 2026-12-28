import { RowButton } from "@/ui/button.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createHowItWorksDialogOpening } from "../stores/how-it-works-dialog-opening.ts"
import { HowItWorksDialog } from "./how-it-works-dialog.tsx"

/** The sidebar row that opens the explanation of Agent OS. */
export function HowItWorksSidebarRow() {
  const dialog = createHowItWorksDialogOpening()
  return (
    <>
      <RowButton place="sidebar" onClick={() => dialog.show()}>
        <SolarIcon name="info" />
        <span>How Agent OS works</span>
      </RowButton>
      <HowItWorksDialog open={dialog.isOpen()} onClose={() => dialog.hide()} />
    </>
  )
}
