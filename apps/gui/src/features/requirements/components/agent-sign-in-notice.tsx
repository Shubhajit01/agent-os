import { AGENT_PRESETS, type AgentName, agentDisplayName } from "@agent-os/domain"
import { Match, Show, Switch } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { CommandText } from "@/ui/command-text.tsx"
import { createAgentSignIn } from "../stores/agent-sign-in.ts"

/** The agent refused to work because it has no login: one press signs in. */
export function AgentSignInNotice(props: {
  agent: AgentName
  /** What the user does after the sign-in, such as "Send your message again." */
  nextStep: string
}) {
  const { signInProgress, signIn } = createAgentSignIn(() => props.agent)
  const agentName = () => agentDisplayName(props.agent)
  const failure = () => {
    const progress = signInProgress()
    return progress._tag === "Failed" ? progress.reason : undefined
  }
  return (
    <div class="flex flex-col items-start gap-3">
      <Switch
        fallback={
          <>
            <AlertText>{agentName()} is not signed in.</AlertText>
            <Button busy={signInProgress()._tag === "OpeningThePage"} onClick={signIn}>
              Sign in
            </Button>
          </>
        }
      >
        <Match when={failure()}>
          {(reason) => (
            <>
              <AlertText>The sign-in did not work: {reason()}</AlertText>
              <Show when={AGENT_PRESETS[props.agent]?.signIn.command}>
                {(command) => (
                  <>
                    <span class="text-xs text-zinc-600">You can also sign in in a terminal:</span>
                    <CommandText command={command()} />
                  </>
                )}
              </Show>
              <Button onClick={signIn}>Try again</Button>
            </>
          )}
        </Match>
        <Match when={signInProgress()._tag === "WaitingForTheBrowser"}>
          <span role="status" class="text-sm text-zinc-600">
            Sign in on the page that opened in your browser.
          </span>
          <Button variant="quiet" onClick={signIn}>
            Open the page again
          </Button>
        </Match>
        <Match when={signInProgress()._tag === "SignedIn"}>
          <span role="status" class="text-sm text-zinc-600">
            {agentName()} is signed in. {props.nextStep}
          </span>
        </Match>
      </Switch>
    </div>
  )
}
