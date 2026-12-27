import type { ProjectId, RequirementId } from "@agent-os/domain"
import { Loading, Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { ButtonLink } from "@/ui/button.tsx"
import { Composer, ComposerActions, ComposerSendButton, ComposerTextBox } from "@/ui/composer.tsx"
import { createChatAgentName } from "../api/chat-agent-name.ts"
import { createNewRequirementComposer } from "../stores/new-requirement-composer.ts"

/**
 * The chat box of a project's Home, always at the bottom of the page: the user says what they want
 * built, and the new draft of `project` opens in its panel, where the chat with the agent goes on.
 */
export function NewRequirementComposerBox(props: {
  project: ProjectId
  openNewRequirement: (requirement: RequirementId, firstMessage: string) => void
  /** `true`: the cursor starts in the box ("New requirement" on the project's Requirements tab). */
  focusAtStart: boolean
  onFocusedAtStart: () => void
}) {
  const agentName = createChatAgentName()
  const composer = createNewRequirementComposer(props.project, props.openNewRequirement)
  const canSend = () =>
    agentName() !== undefined &&
    composer.draftText().trim() !== "" &&
    composer.composerState()._tag !== "CreatingRequirement"
  const focusOnceShown = (textBox: HTMLTextAreaElement) => {
    if (!props.focusAtStart) return
    requestAnimationFrame(() => {
      textBox.focus()
      props.onFocusedAtStart()
    })
  }
  return (
    <Loading>
      <div class="sticky bottom-0 mt-auto bg-white pt-2 pb-6">
        <Composer size="large" canSend={canSend()} onSend={() => composer.createRequirement()}>
          <ComposerTextBox
            ref={focusOnceShown}
            label="Say what you want built"
            placeholder="Say what you want built…"
            value={composer.draftText()}
            onValueChange={(text) => composer.changeDraftText(text)}
            enterSends
          />
          <ComposerActions>
            <Show
              when={agentName()}
              fallback={
                <ButtonLink variant="outline" href="/settings">
                  Add an agent first
                </ButtonLink>
              }
            >
              {(name) => <span class="text-sm text-zinc-600">{name()}</span>}
            </Show>
            <Show when={composer.composerState()._tag === "CreateFailed"}>
              <AlertText>The requirement was not added. Try again.</AlertText>
            </Show>
            <ComposerSendButton />
          </ComposerActions>
        </Composer>
      </div>
    </Loading>
  )
}
