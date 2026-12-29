import type { ProjectId, RequirementId } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { Loading, onSettled, Show } from "solid-js"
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

function NewRequirementTextBox(props: {
  composer: NewRequirementComposer
  focusAtStart: boolean
  onFocusedAtStart: () => void
}) {
  let textBox: HTMLTextAreaElement | undefined
  onSettled(() => {
    if (!props.focusAtStart) return
    textBox?.focus()
    props.onFocusedAtStart()
  })
  return (
    <ComposerTextBox
      ref={(element) => {
        textBox = element
      }}
      label="Say what you want built"
      placeholder="Say what you want built…"
      value={props.composer.draftText()}
      onValueChange={(text) => props.composer.changeDraftText(text)}
      enterSends
    />
  )
}

/**
 * The chat box of a project's Home: the user says what they want built and picks the model and effort, and the
 * new draft of `project` opens in its panel, where the chat with the agent goes on. `context` says
 * where the requirement goes, on top of the box.
 */
export function NewRequirementComposerBox(props: {
  project: ProjectId
  context?: JSX.Element
  openNewRequirement: (requirement: RequirementId, firstMessage: string) => void
  /** `true`: the cursor starts in the box ("New requirement" on the project's Requirements tab). */
  focusAtStart: boolean
  onFocusedAtStart: () => void
}) {
  const agent = createChatAgent()
  const composer = createNewRequirementComposer(props.project, props.openNewRequirement)
  const canSend = () =>
    agent() !== undefined &&
    composer.draftText().trim() !== "" &&
    composer.composerState()._tag !== "CreatingRequirement"
  return (
    <Loading>
      <ComposerFrame context={props.context}>
        <Composer canSend={canSend()} onSend={() => composer.createRequirement()}>
          <NewRequirementTextBox
            composer={composer}
            focusAtStart={props.focusAtStart}
            onFocusedAtStart={props.onFocusedAtStart}
          />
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
