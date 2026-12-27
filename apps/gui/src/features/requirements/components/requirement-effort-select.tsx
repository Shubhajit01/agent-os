import { type Agent, agentDisplayName, type Requirement } from "@agent-os/domain"
import { Loading, Show } from "solid-js"
import { createAgentModelOffer } from "@/lib/agent-model-offer.ts"
import { effortLimitOfValue } from "@/lib/effort-limit-choices.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Select } from "@/ui/select.tsx"
import { Skeleton } from "@/ui/skeleton.tsx"
import type { RequirementEffortChoice } from "../stores/requirement-effort-choice.ts"
import {
  requirementEffortItems,
  requirementEffortValue,
} from "../utils/requirement-effort-choices.ts"

/**
 * The highest reasoning effort of the requirement's chat, planning and tasks. The efforts come from
 * the agent itself, which takes a few seconds to start, so the list loads apart from the panel.
 */
export function RequirementEffortSelect(props: {
  agent: Agent
  requirement: Requirement
  effortChoice: RequirementEffortChoice
}) {
  const offerState = createAgentModelOffer(() => props.agent.name)
  const offer = () => {
    const state = offerState()
    return state._tag === "Offered" ? state.offer : undefined
  }
  const saveFailure = () => {
    const state = props.effortChoice.effortChoiceState()
    return state._tag === "SaveFailed" ? state.reason : undefined
  }
  return (
    <Loading fallback={<Skeleton class="h-7 w-40" />}>
      <Select
        look="quiet"
        label={`Highest reasoning effort of ${agentDisplayName(props.agent.name)} for this requirement`}
        items={requirementEffortItems({
          agentLimit: props.agent.modelSettings.effortLimit,
          offer: offer(),
          saved: props.requirement.effortLimit,
        })}
        value={requirementEffortValue(props.requirement.effortLimit)}
        onValueChange={(value) => props.effortChoice.chooseEffortLimit(effortLimitOfValue(value))}
      />
      <Show when={saveFailure()}>
        {(reason) => <AlertText>The effort was not saved: {reason()}</AlertText>}
      </Show>
    </Loading>
  )
}
