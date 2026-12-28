import { IconButton } from "@/ui/button.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { createHowItWorksDialogOpening } from "../stores/how-it-works-dialog-opening.ts"
import { HowItWorksDialog } from "./how-it-works-dialog.tsx"

/** The button that opens the explanation of Agent OS. */
export function HowItWorksButton() {
  const dialog = createHowItWorksDialogOpening()
  return (
    <>
      <IconButton label="How Agent OS works" onClick={() => dialog.show()}>
        <SolarIcon name="info" />
      </IconButton>
      <HowItWorksDialog open={dialog.isOpen()} onClose={() => dialog.hide()} />
    </>
  )
}
