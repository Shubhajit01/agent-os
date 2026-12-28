import { type Agent, type AgentEffortLimit, agentDisplayName } from "@agent-os/domain"
import { Loading, Show } from "solid-js"
import { AgentIconAsName } from "@/components/icons/agent-icon.tsx"
import { createAgentModelOffer } from "@/lib/agent-model-offer.ts"
import { effortLimitOfValue } from "@/lib/effort-limit-choices.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Select } from "@/ui/select.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"
import {
  requirementEffortItems,
  requirementEffortValue,
} from "../utils/requirement-effort-choices.ts"

/**
 * The agent of a requirement and its highest reasoning effort, in the actions of a composer. The
 * efforts come from the agent itself, which takes a few seconds to start, so the list loads apart.
 * `effortLimit` undefined: the agent's limit from Settings, which the select then names.
 */
export function AgentAndEffortChoice(props: {
  agent: Agent
  effortLimit: AgentEffortLimit | undefined
  chooseEffortLimit: (effortLimit: AgentEffortLimit | undefined) => void
  saveFailure?: string | undefined
  /** What the effort is for, at the end of the select's label. */
  effortOf?: "this requirement" | "the new draft"
}) {
  const offerState = createAgentModelOffer(() => props.agent.name)
  const offer = () => {
    const state = offerState()
    return state._tag === "Offered" ? state.offer : undefined
  }
  return (
    <>
      <span class="flex items-center px-1.5 font-medium whitespace-nowrap text-zinc-800">
        <AgentIconAsName agent={props.agent.name} />
      </span>
      <Loading fallback={<WaitingForContent label="Loading the efforts" class="h-7 w-32" />}>
        <Select
          label={`Highest reasoning effort of ${agentDisplayName(props.agent.name)} for ${props.effortOf ?? "this requirement"}`}
          items={requirementEffortItems({
            agentLimit: props.agent.modelSettings.effortLimit,
            offer: offer(),
            saved: props.effortLimit,
          })}
          value={requirementEffortValue({
            agentLimit: props.agent.modelSettings.effortLimit,
            saved: props.effortLimit,
          })}
          onValueChange={(value) => props.chooseEffortLimit(effortLimitOfValue(value))}
        />
      </Loading>
      <Show when={props.saveFailure}>
        {(reason) => <AlertText>The effort was not saved: {reason()}</AlertText>}
      </Show>
    </>
  )
}
