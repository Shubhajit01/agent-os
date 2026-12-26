import { FirstProjectStepButton } from "@/components/first-project-step-button.tsx"
import { setupProblemInWords, useComputerSetup } from "@/lib/computer-setup.ts"
import { EmptyState } from "@/ui/empty-state.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/** A page's empty state while the user has no project, with the page's one action: the next step. */
export function NoProjectYetState() {
  const { setupNow } = useComputerSetup()
  const problem = () => {
    const setup = setupNow()
    return setup === undefined ? undefined : setupProblemInWords(setup)
  }
  return (
    <EmptyState
      icon={<SolarIcon name="folder" size={32} />}
      title={problem() ?? "No project yet"}
      action={<FirstProjectStepButton />}
    />
  )
}
