import { Show } from "solid-js"
import { Markdown } from "@/components/markdown.tsx"
import { NOT_PAINTED_FAR_FROM_SCREEN } from "@/ui/far-from-screen.ts"

/**
 * One message of a chat. `justArrived` moves it in; the chat that was there before does not move.
 * The agent writes markdown; the user's words show as they typed them.
 */
export function ChatMessage(props: {
  who: string
  /** Only screen readers get `who`. */
  hideWho?: boolean
  text: string
  fromUser: boolean
  justArrived?: boolean
  stillBeingWritten?: boolean
}) {
  return (
    <div
      class={[
        `flex shrink-0 flex-col gap-2 ${NOT_PAINTED_FAR_FROM_SCREEN}`,
        props.fromUser ? "max-w-[78%] items-end self-end" : "max-w-[86%]",
        { "arrival-motion": props.justArrived ?? false },
      ]}
    >
      <span class={props.hideWho ? "sr-only" : "text-xs text-zinc-500"}>{props.who}</span>
      <div
        class={
          props.fromUser
            ? "rounded-2xl rounded-br-sm bg-zinc-100 px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap"
            : "py-0.5 text-sm leading-relaxed text-zinc-800"
        }
      >
        <Show when={!props.fromUser} fallback={props.text}>
          <Markdown text={props.text} stillBeingWritten={props.stillBeingWritten} />
        </Show>
      </div>
    </div>
  )
}
