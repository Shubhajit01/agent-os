import { computerIsReady, setupIsInProgress } from "@agent-os/domain"
import { Show } from "solid-js"
import { useAddProjectDialogOpening } from "@/lib/add-project-dialog-opening.ts"
import { useComputerSetup } from "@/lib/computer-setup.ts"
import { SETUP_PATH } from "@/lib/screen-paths.ts"
import { Button, ButtonLink } from "@/ui/button.tsx"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"

/**
 * What the user does next to get a first project: finish the setup of this computer, then "Add a
 * project". `outline` where the page has its own main action, such as the sidebar.
 */
export function FirstProjectStepButton(props: { variant?: "primary" | "outline" }) {
  const { setupNow } = useComputerSetup()
  const addProjectDialog = useAddProjectDialogOpening()
  const variant = () => props.variant ?? "primary"
  return (
    <Show
      when={setupNow()}
      fallback={
        <LoadingPlaceholder label="Checking this computer">
          <Skeleton class="h-8 w-32" />
        </LoadingPlaceholder>
      }
    >
      {(setup) => (
        <Show
          when={computerIsReady(setup())}
          fallback={
            <ButtonLink variant={variant()} href={SETUP_PATH}>
              {setupIsInProgress(setup()) ? "Show the install" : "Finish setup"}
            </ButtonLink>
          }
        >
          <Button variant={variant()} onClick={() => addProjectDialog.show()}>
            <SolarIcon name="plus" size={16} />
            Add a project
          </Button>
        </Show>
      )}
    </Show>
  )
}
