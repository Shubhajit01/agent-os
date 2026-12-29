import {
  type Agent,
  type AgentEffortLimit,
  type AgentModelChoice,
  agentDisplayName,
  type ModelSettingsOfRequirement,
} from "@agent-os/domain"
import { Loading, Show } from "solid-js"
import { AgentIconAsName } from "@/components/icons/agent-icon.tsx"
import { createAgentModelOffer } from "@/lib/agent-model-offer.ts"
import { effortLimitOfValue } from "@/lib/effort-limit-choices.ts"
import { modelChoiceItems, modelChoiceOfValue, modelChoiceValue } from "@/lib/model-choices.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Select } from "@/ui/select.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"
import {
  requirementEffortItems,
  requirementEffortValue,
} from "../utils/requirement-effort-choices.ts"

/**
 * The agent of a requirement, its model and its highest reasoning effort, in the actions of a
 * composer. The models and efforts come from the agent itself, which takes a few seconds to start,
 * so the lists load apart. A setting that is not chosen: the agent's setting from Settings, which
 * the select then names.
 */
export function AgentModelAndEffortChoice(props: {
  agent: Agent
  chosen: ModelSettingsOfRequirement
  chooseModel: (modelChoice: AgentModelChoice) => void
  chooseEffortLimit: (effortLimit: AgentEffortLimit) => void
  saveFailure?: string | undefined
  /** What the settings are for, at the end of each select's label. */
  settingsOf?: "this requirement" | "the new draft" | "the chat"
}) {
  const offerState = createAgentModelOffer(() => props.agent.name)
  const offer = () => {
    const state = offerState()
    return state._tag === "Offered" ? state.offer : undefined
  }
  const modelChoiceThatCounts = () =>
    props.chosen.modelChoice ?? props.agent.modelSettings.modelChoice
  const labelEnd = () =>
    `of ${agentDisplayName(props.agent.name)} for ${props.settingsOf ?? "this requirement"}`
  return (
    <>
      <span class="flex items-center px-1.5 font-medium whitespace-nowrap text-zinc-800">
        <AgentIconAsName agent={props.agent.name} />
      </span>
      <Loading fallback={<WaitingForContent label="Loading the models" class="h-7 w-56" />}>
        <Select
          label={`Model ${labelEnd()}`}
          items={modelChoiceItems({
            agentName: agentDisplayName(props.agent.name),
            offer: offer(),
            saved: modelChoiceThatCounts(),
          })}
          value={modelChoiceValue(modelChoiceThatCounts())}
          onValueChange={(value) => props.chooseModel(modelChoiceOfValue(value))}
        />
        <Select
          label={`Highest reasoning effort ${labelEnd()}`}
          items={requirementEffortItems({
            agentLimit: props.agent.modelSettings.effortLimit,
            offer: offer(),
            saved: props.chosen.effortLimit,
          })}
          value={requirementEffortValue({
            agentLimit: props.agent.modelSettings.effortLimit,
            saved: props.chosen.effortLimit,
          })}
          onValueChange={(value) => props.chooseEffortLimit(effortLimitOfValue(value))}
        />
      </Loading>
      <Show when={props.saveFailure}>
        {(reason) => <AlertText>The choice was not saved: {reason()}</AlertText>}
      </Show>
    </>
  )
}
