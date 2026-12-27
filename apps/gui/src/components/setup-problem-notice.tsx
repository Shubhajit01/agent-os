import { Show } from "solid-js"
import {
  agentOsSolvesTheProblem,
  setupProblemInWords,
  useComputerSetup,
} from "@/lib/computer-setup.ts"
import { SETUP_PATH } from "@/lib/screen-paths.ts"
import { ButtonLink } from "@/ui/button.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"

/** For a user with projects: something that the agents need stopped, such as the forge. */
export function SetupProblemNotice() {
  const { setupNow } = useComputerSetup()
  const problem = () => {
    const setup = setupNow()
    return setup === undefined ? undefined : setupProblemInWords(setup)
  }
  const userCanHelp = () => {
    const setup = setupNow()
    return setup !== undefined && !agentOsSolvesTheProblem(setup)
  }
  return (
    <Show when={problem()}>
      {(words) => (
        <div class="mx-1 mt-3" role="status">
          <EmptyState
            size="compact"
            title={words()}
            action={
              <Show when={userCanHelp()}>
                <ButtonLink variant="outline" href={SETUP_PATH}>
                  Open setup
                </ButtonLink>
              </Show>
            }
          />
        </div>
      )}
    </Show>
  )
}
