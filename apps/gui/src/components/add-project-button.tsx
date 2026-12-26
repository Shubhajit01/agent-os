import { useAddProjectDialogOpening } from "@/lib/add-project-dialog-opening.ts"
import { Button } from "@/ui/button.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/**
 * "Add a project": opens the app layout's dialog that asks which repo. `outline` where the page
 * has its own main action, such as the sidebar.
 */
export function AddProjectButton(props: { variant?: "primary" | "outline" }) {
  const addProjectDialog = useAddProjectDialogOpening()
  return (
    <Button variant={props.variant ?? "primary"} onClick={() => addProjectDialog.show()}>
      <SolarIcon name="plus" size={16} />
      Add a project
    </Button>
  )
}
