import type { RequirementMessage } from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { For, Show } from "solid-js"
import { AlertText } from "@/ui/alert-text.tsx"
import { Composer, ComposerActions, ComposerSendButton, ComposerTextBox } from "@/ui/composer.tsx"
import { StatusDot } from "@/ui/status-dot.tsx"
import type { RequirementChat } from "../stores/requirement-chat.ts"

/** One message. `justArrived` moves it in; the chat that was there before does not move. */
function ChatMessage(props: {
  who: string
  text: string
  fromUser: boolean
  justArrived?: boolean
}) {
  return (
    <div
      class={[
        "flex flex-col gap-2",
        props.fromUser ? "max-w-[78%] items-end self-end" : "max-w-[86%]",
        { "arrival-motion": props.justArrived ?? false },
      ]}
    >
      <span class="text-xs text-zinc-500">{props.who}</span>
      <div
        class={
          props.fromUser
            ? "rounded-2xl rounded-br-sm bg-zinc-100 px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap"
            : "py-0.5 text-sm leading-relaxed whitespace-pre-wrap text-zinc-800"
        }
      >
        {props.text}
      </div>
    </div>
  )
}

/** The chat with the agent: the saved messages, the turn in flight, and the reply box. */
export function RequirementChatColumn(props: {
  messages: ReadonlyArray<RequirementMessage>
  agentName: string
  agentSignInCommand: string | undefined
  chat: RequirementChat
  canChat: boolean
  /** In the place of the reply box when the user cannot chat: the box that changes a locked requirement. */
  boxWhenChatIsOver?: JSX.Element
}) {
  const turnNotLoadedYet = () => props.chat.turnNotLoadedYet(props.messages.length)
  const agentIsWriting = () => props.chat.turnState()._tag === "AgentWriting"
  return (
    <div class="flex min-w-0 flex-[999_1_420px] flex-col gap-4 p-6">
      <div class="flex grow flex-col gap-4 overflow-y-auto" aria-live="polite">
        <For each={props.messages} keyed={(message) => message.seq}>
          {(message) => (
            <ChatMessage
              who={message().role === "user" ? "You" : props.agentName}
              text={message().text}
              fromUser={message().role === "user"}
            />
          )}
        </For>
        <Show when={turnNotLoadedYet()}>
          {(turn) => (
            <>
              <Show when={turn().userText}>
                {(userText) => (
                  <ChatMessage who="You" text={userText()} fromUser={true} justArrived />
                )}
              </Show>
              <Show when={turn().replyText !== ""}>
                <ChatMessage
                  who={props.agentName}
                  text={turn().replyText}
                  fromUser={false}
                  justArrived
                />
              </Show>
              <Show when={turn().agentIsWriting}>
                <div class="flex items-center gap-2 text-xs text-zinc-500">
                  <StatusDot tone="brand" pulsing />
                  <span>{props.agentName} is writing</span>
                </div>
              </Show>
            </>
          )}
        </Show>
        <Show when={props.chat.turnState()._tag === "AgentNotSignedIn"}>
          <AlertText>
            {props.agentName} is not signed in.{" "}
            <Show when={props.agentSignInCommand} fallback="Sign in to it in a terminal">
              {(command) => (
                <>
                  Run <code class="font-mono">{command()}</code> in a terminal
                </>
              )}
            </Show>
            , then send your message again.
          </AlertText>
        </Show>
        <Show when={props.chat.turnState()._tag === "TurnFailed"}>
          <AlertText>The agent did not answer. Send your message again to retry.</AlertText>
        </Show>
      </div>
      <Show when={props.canChat} fallback={props.boxWhenChatIsOver}>
        <Composer
          canSend={!agentIsWriting() && props.chat.draftText().trim() !== ""}
          onSend={() => props.chat.sendMessage(props.messages.length)}
        >
          <ComposerTextBox
            label="Reply"
            placeholder="Answer the agent, or add detail…"
            value={props.chat.draftText()}
            onValueChange={(text) => props.chat.changeDraftText(text)}
            enterSends
          />
          <ComposerActions>
            <span class="text-xs text-zinc-500">Enter to send</span>
            <ComposerSendButton />
          </ComposerActions>
        </Composer>
      </Show>
    </div>
  )
}
