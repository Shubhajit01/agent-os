import { AGENT_PRESETS, type AgentName } from "@agent-os/domain"
import { Show } from "solid-js"
import { CommandText } from "@/ui/command-text.tsx"

/** How the user signs in to an agent. Agent OS only shows the command and never runs it. */
export function AgentSignInSteps(props: { agent: AgentName }) {
  const preset = () => AGENT_PRESETS[props.agent]
  return (
    <Show
      when={preset()}
      fallback={<span class="text-sm text-zinc-600">Sign in with the agent's own program.</span>}
    >
      {(known) => (
        <div class="flex flex-col items-start gap-2">
          <span class="text-sm text-zinc-600">Run this command in a terminal:</span>
          <CommandText command={known().signIn.command} />
          <a
            class="text-xs text-zinc-600 underline"
            href={known().signIn.installPage}
            target="_blank"
            rel="noreferrer"
          >
            Command not found? Install {known().displayName}
          </a>
        </div>
      )}
    </Show>
  )
}
