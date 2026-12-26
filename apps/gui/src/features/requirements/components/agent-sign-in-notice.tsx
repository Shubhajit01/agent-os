import { AGENT_PRESETS, type AgentName, agentDisplayName } from "@agent-os/domain"
import { Match, Show, Switch } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { CommandText } from "@/ui/command-text.tsx"
import { createAgentSignIn } from "../stores/agent-sign-in.ts"

/** The agent refused the user's message because it has no login: one press signs in. */
export function AgentSignInNotice(props: { agent: AgentName }) {
  const { signInState, signIn } = createAgentSignIn(() => props.agent)
  const agentName = () => agentDisplayName(props.agent)
  const isStarting = () =>
    signInState()._tag === "AskingTheDaemon" || signInState()._tag === "StartingTheSignIn"
  const failure = () => {
    const state = signInState()
    return state._tag === "Failed" ? state.reason : undefined
  }
  return (
    <div class="flex flex-col items-start gap-3">
      <Switch
        fallback={
          <>
            <AlertText>{agentName()} is not signed in.</AlertText>
            <Button busy={isStarting()} onClick={signIn}>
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
        <Match when={signInState()._tag === "WaitingForTheBrowser"}>
          <span role="status" class="text-sm text-zinc-600">
            Sign in on the page that opened in your browser.
          </span>
        </Match>
        <Match when={signInState()._tag === "SignedIn"}>
          <span role="status" class="text-sm text-zinc-600">
            {agentName()} is signed in. Send your message again.
          </span>
        </Match>
      </Switch>
    </div>
  )
}
