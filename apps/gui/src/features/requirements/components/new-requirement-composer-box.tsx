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
import { Select } from "@/ui/select.tsx"
import { createNewRequirementChoices } from "../api/new-requirement-choices.ts"
import { createNewRequirementComposer } from "../stores/new-requirement-composer.ts"

/**
 * Home's chat box, always at the bottom of the page: the user says what they want built, picks the
 * project in the row on top, and the new draft opens in its panel, where the chat with the agent
 * goes on.
 */
export function NewRequirementComposerBox(props: {
  openNewRequirement: (project: ProjectId, requirement: RequirementId, firstMessage: string) => void
  /** `true`: the cursor starts in the box ("New requirement" on a project's Requirements tab). */
  focusAtStart: boolean
  /** The project picked when the box opens, such as the project of that Requirements tab. */
  projectPickedAtStart?: ProjectId | undefined
  onFocusedAtStart: () => void
}) {
  const choices = createNewRequirementChoices()
  const composer = createNewRequirementComposer(
    props.openNewRequirement,
    props.projectPickedAtStart,
  )
  const projectForNewRequirement = () => composer.pickedProject() ?? choices().projects[0]?.id
  const canSend = () =>
    choices().agentName !== undefined &&
    composer.draftText().trim() !== "" &&
    composer.composerState()._tag !== "CreatingRequirement"
  const send = () => {
    const project = projectForNewRequirement()
    if (project !== undefined) composer.createRequirement(project)
  }
  const focusOnceShown = (textBox: HTMLTextAreaElement) => {
    if (!props.focusAtStart) return
    requestAnimationFrame(() => {
      textBox.focus()
      props.onFocusedAtStart()
    })
  }
  return (
    <Loading>
      <Show when={choices().projects.length > 0}>
        <div class="sticky bottom-0 mt-auto bg-white pt-2 pb-6">
          <ComposerFrame
            choicesAbove={
              <Select
                label="Project"
                look="quiet"
                icon="folder"
                items={choices().projects.map((project) => ({
                  value: project.id,
                  label: project.name,
                }))}
                value={projectForNewRequirement()}
                onValueChange={(project) => composer.pickProject(project)}
              />
            }
          >
            <Composer size="large" canSend={canSend()} onSend={send}>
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
                  when={choices().agentName}
                  fallback={
                    <ButtonLink variant="outline" href="/settings">
                      Add an agent first
                    </ButtonLink>
                  }
                >
                  {(agentName) => <span class="text-sm text-zinc-600">{agentName()}</span>}
                </Show>
                <Show when={composer.composerState()._tag === "CreateFailed"}>
                  <AlertText>The requirement was not added. Try again.</AlertText>
                </Show>
                <ComposerSendButton />
              </ComposerActions>
            </Composer>
          </ComposerFrame>
        </div>
      </Show>
    </Loading>
  )
}
