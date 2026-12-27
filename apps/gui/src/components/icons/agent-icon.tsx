import { type Agent, agentDisplayName } from "@agent-os/domain"
import { Show } from "solid-js"
import { agentIcons } from "@/assets/icons/agent-icons.ts"
import { IconDrawing, SolarIcon } from "@/ui/solar-icon.tsx"

/** The mark of a coding agent, beside its name. An agent that Agent OS does not know has a terminal. */
export function AgentIcon(props: { agent: Agent["name"]; size?: number }) {
  return (
    <Show
      when={agentIcons[props.agent]}
      fallback={<SolarIcon name="terminal" size={props.size ?? 16} />}
    >
      {(body) => <IconDrawing body={body()} size={props.size ?? 16} />}
    </Show>
  )
}

/**
 * The mark of a coding agent in the place of its name; the name shows on hover. An agent without a mark
 * of its own keeps its name on the page, because nobody can tell it from the terminal icon.
 */
export function AgentIconAsName(props: { agent: Agent["name"] }) {
  return (
    <Show when={agentIcons[props.agent]} fallback={agentDisplayName(props.agent)}>
      <span
        role="img"
        aria-label={agentDisplayName(props.agent)}
        title={agentDisplayName(props.agent)}
        class="inline-flex"
      >
        <AgentIcon agent={props.agent} size={18} />
      </span>
    </Show>
  )
}
