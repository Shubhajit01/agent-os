import type { RequirementMessage } from "@agent-os/domain"
import { For, Show } from "solid-js"
import type { RequirementChat } from "../stores/requirement-chat.ts"

function ChatMessage(props: { who: string; text: string; fromUser: boolean }) {
  return (
    <div
      class={
        props.fromUser
          ? "flex max-w-[78%] flex-col items-end gap-2 self-end"
          : "flex max-w-[86%] flex-col gap-2"
      }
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
  chat: RequirementChat
  canChat: boolean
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
                {(userText) => <ChatMessage who="You" text={userText()} fromUser={true} />}
              </Show>
              <Show when={turn().replyText !== ""}>
                <ChatMessage who={props.agentName} text={turn().replyText} fromUser={false} />
              </Show>
              <Show when={turn().agentIsWriting}>
                <div class="flex items-center gap-2 text-xs text-zinc-500">
                  <span aria-hidden="true" class="size-2 animate-pulse rounded-full bg-brand" />
                  <span>{props.agentName} is writing</span>
                </div>
              </Show>
            </>
          )}
        </Show>
        <Show when={props.chat.turnState()._tag === "TurnFailed"}>
          <p class="text-xs text-red-700" role="alert">
            The agent did not answer. Send your message again to retry.
          </p>
        </Show>
      </div>
      <Show when={props.canChat}>
        <form
          class="flex flex-col gap-2 rounded-2xl border border-zinc-200 px-4 pt-4 pb-2"
          onSubmit={(event) => {
            event.preventDefault()
            props.chat.sendMessage(props.messages.length)
          }}
        >
          <label for="requirement-reply" class="sr-only">
            Reply
          </label>
          <textarea
            id="requirement-reply"
            rows={2}
            placeholder="Answer the agent, or add detail…"
            class="resize-none bg-transparent text-sm outline-none"
            value={props.chat.draftText()}
            onInput={(event) => props.chat.changeDraftText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault()
                props.chat.sendMessage(props.messages.length)
              }
            }}
          />
          <div class="flex items-center">
            <span class="text-xs text-zinc-500">Enter to send</span>
            <span class="grow" />
            <button
              type="submit"
              aria-label="Send"
              disabled={agentIsWriting() || props.chat.draftText().trim() === ""}
              class="flex size-9 items-center justify-center rounded-full bg-zinc-900 text-white disabled:opacity-50"
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              >
                <path d="M12 19V5M6 11l6-6 6 6" />
              </svg>
            </button>
          </div>
        </form>
      </Show>
    </div>
  )
}
