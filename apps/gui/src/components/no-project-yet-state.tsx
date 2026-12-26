import { AddProjectButton } from "@/components/add-project-button.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/** A page's empty state while the user has no project, with the page's one action: "Add a project". */
export function NoProjectYetState() {
  return (
    <EmptyState
      icon={<SolarIcon name="folder" size={32} />}
      title="No project yet"
      action={<AddProjectButton />}
    />
  )
}
