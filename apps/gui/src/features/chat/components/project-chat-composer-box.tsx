import type { JSX } from "@solidjs/web"
import { onSettled, Show } from "solid-js"
import { ButtonLink } from "@/ui/button.tsx"
import {
  Composer,
  ComposerActions,
  ComposerFrame,
  ComposerSendButton,
  ComposerTextBox,
} from "@/ui/composer.tsx"
import type { ProjectChatStore } from "../stores/project-chat.ts"

/** The box of a project's Home: the user asks about the project or says what they want. */
export function ProjectChatComposerBox(props: {
  chat: ProjectChatStore
  hasAgent: boolean
  /** The model and effort of the chat. */
  agentModelAndEffort: JSX.Element
  context?: JSX.Element
}) {
  let textBox: HTMLTextAreaElement | undefined
  onSettled(() => textBox?.focus())
  return (
    <ComposerFrame context={props.context}>
      <Composer
        canSend={props.hasAgent && props.chat.canSend()}
        onSend={() => props.chat.sendMessage()}
        onStop={props.chat.agentIsWriting() ? () => props.chat.stopReply() : undefined}
      >
        <ComposerTextBox
          ref={(element) => {
            textBox = element
          }}
          label="Message"
          placeholder="Ask about the project, or say what you want…"
          value={props.chat.draftText()}
          onValueChange={(text) => props.chat.changeDraftText(text)}
          enterSends
        />
        <ComposerActions>
          <Show
            when={props.hasAgent}
            fallback={
              <ButtonLink variant="outline" href="/settings">
                Add an agent first
              </ButtonLink>
            }
          >
            {props.agentModelAndEffort}
          </Show>
          <ComposerSendButton />
        </ComposerActions>
      </Composer>
    </ComposerFrame>
  )
}
