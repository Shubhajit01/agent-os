import { useAddProjectDialogOpening } from "@/lib/add-project-dialog-opening.ts"
import { Button } from "@/ui/button.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/** "Add a project": opens the app layout's dialog that asks which repo. */
export function AddProjectButton() {
  const addProjectDialog = useAddProjectDialogOpening()
  return (
    <Button variant="primary" onClick={() => addProjectDialog.show()}>
      <SolarIcon name="add" size={16} />
      Add a project
    </Button>
  )
}
