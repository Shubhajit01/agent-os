import type { ProjectId, RequirementId } from "@agent-os/domain"
import { Loading, Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { ButtonLink } from "@/ui/button.tsx"
import {
  Composer,
  ComposerActions,
  ComposerFrame,
  ComposerSendButton,
  ComposerTextBox,
} from "@/ui/composer.tsx"
import { createChatAgent } from "../api/chat-agent.ts"
import {
  createNewRequirementComposer,
  type NewRequirementComposer,
} from "../stores/new-requirement-composer.ts"
import { AgentModelAndEffortChoice } from "./agent-model-and-effort-choice.tsx"

function NewRequirementTextBox(props: { composer: NewRequirementComposer }) {
  return (
    <ComposerTextBox
      label="Say what you want built"
      placeholder="Say what you want built…"
      value={props.composer.draftText()}
      onValueChange={(text) => props.composer.changeDraftText(text)}
      enterSends
    />
  )
}

/**
 * The box for a new requirement: the user says what they want built and picks the model and effort,
 * and the new draft of `project` opens in its panel, where the chat with the agent goes on.
 */
export function NewRequirementComposerBox(props: {
  project: ProjectId
  openNewRequirement: (requirement: RequirementId) => void
}) {
  const agent = createChatAgent()
  const composer = createNewRequirementComposer(props.project, props.openNewRequirement)
  const canSend = () =>
    agent() !== undefined &&
    composer.draftText().trim() !== "" &&
    composer.composerState()._tag !== "CreatingRequirement"
  return (
    <Loading>
      <ComposerFrame>
        <Composer canSend={canSend()} onSend={() => composer.createRequirement()}>
          <NewRequirementTextBox composer={composer} />
          <ComposerActions>
            <Show
              when={agent()}
              fallback={
                <ButtonLink variant="outline" href="/settings">
                  Add an agent first
                </ButtonLink>
              }
            >
              {(chatAgent) => (
                <AgentModelAndEffortChoice
                  agent={chatAgent()}
                  chosen={composer.chosenModelSettings()}
                  chooseModel={(modelChoice) => composer.chooseModelChoice(modelChoice)}
                  chooseEffortLimit={(limit) => composer.chooseEffortLimit(limit)}
                />
              )}
            </Show>
            <Show when={composer.composerState()._tag === "CreateFailed"}>
              <AlertText>The requirement was not added. Try again.</AlertText>
            </Show>
            <ComposerSendButton />
          </ComposerActions>
        </Composer>
      </ComposerFrame>
    </Loading>
  )
}
