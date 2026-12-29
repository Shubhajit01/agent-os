import {
  type ProjectChatMessage,
  type ProjectId,
  type Requirement,
  type RequirementId,
  requirementDisplayName,
  requirementNumberText,
} from "@agent-os/domain"
import type { JSX } from "@solidjs/web"
import { createEffect, For, Show } from "solid-js"
import { momentInWords } from "@/lib/moment-in-words.ts"
import { projectHomeRequirementPanelPath } from "@/lib/screen-paths.ts"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { NOT_PAINTED_FAR_FROM_SCREEN } from "@/ui/far-from-screen.ts"
import { LinkStack, LinkStackRow } from "@/ui/link-stack.tsx"
import { WritingDots } from "@/ui/writing-dots.tsx"
import type { ProjectChatStore } from "../stores/project-chat.ts"

function TextMessage(props: { who: string; text: string; fromUser: boolean }) {
  return (
    <div
      class={[
        `flex shrink-0 flex-col gap-2 ${NOT_PAINTED_FAR_FROM_SCREEN}`,
        props.fromUser ? "max-w-[78%] items-end self-end" : "max-w-[86%]",
      ]}
    >
      <span class="sr-only">{props.who}</span>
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

/** The row of a draft that the agent started. It opens the draft's panel. */
function StartedDraft(props: { project: ProjectId; requirement: Requirement }) {
  return (
    <div class="max-w-[86%]">
      <LinkStack label="Started draft">
        <LinkStackRow href={projectHomeRequirementPanelPath(props.project, props.requirement.id)}>
          <span class="text-xs whitespace-nowrap text-zinc-500">
            {requirementNumberText(props.requirement)}
          </span>
          <span class="truncate font-medium">{requirementDisplayName(props.requirement)}</span>
        </LinkStackRow>
      </LinkStack>
    </div>
  )
}

function ChatEntry(props: {
  project: ProjectId
  message: ProjectChatMessage
  requirementOf: (id: RequirementId) => Requirement | undefined
}) {
  const userText = () => {
    const { content } = props.message
    return content._tag === "UserMessage" ? content.text : undefined
  }
  const replyText = () => {
    const { content } = props.message
    return content._tag === "AgentReply" ? content.text : undefined
  }
  const startedDraft = () => {
    const { content } = props.message
    return content._tag === "DraftStarted" ? props.requirementOf(content.requirement) : undefined
  }
  return (
    <>
      <Show when={userText()}>{(text) => <TextMessage who="You" text={text()} fromUser />}</Show>
      <Show when={replyText()}>
        {(text) => <TextMessage who="Agent" text={text()} fromUser={false} />}
      </Show>
      <Show when={startedDraft()}>
        {(requirement) => <StartedDraft project={props.project} requirement={requirement()} />}
      </Show>
    </>
  )
}

/** Why the last message has no reply, and the way to get one. */
function ReplyThatDidNotFinish(props: { chat: ProjectChatStore; signInNotice: JSX.Element }) {
  const failed = () => {
    const state = props.chat.replyState()
    return state._tag === "ReplyDidNotFinish" ? state : undefined
  }
  const reason = () => {
    const state = failed()
    if (state === undefined) return ""
    if (state.errorCode === "StoppedByUser") return "You stopped the reply."
    if (state.errorCode !== "AgentUsageLimitReached") return "The agent did not answer."
    return state.tryAgainAfter === undefined
      ? "The agent reached its usage limit."
      : `The agent reached its usage limit. It resets ${momentInWords(state.tryAgainAfter)}.`
  }
  return (
    <Show when={failed()}>
      {(state) => (
        <div class="flex flex-col items-start gap-3">
          <Show
            when={state().errorCode === "AgentAuthRequired"}
            fallback={<AlertText>{reason()}</AlertText>}
          >
            {props.signInNotice}
          </Show>
          <Button onClick={() => props.chat.tryReplyAgain()}>Try again</Button>
        </div>
      )}
    </Show>
  )
}

/** The chat so far and the reply that the agent writes. It stays at the newest message. */
export function ProjectChatMessages(props: {
  project: ProjectId
  chat: ProjectChatStore
  requirements: ReadonlyArray<Requirement>
  /** Shows when the agent refuses because it has no login. */
  signInNotice: JSX.Element
}) {
  let endOfChat: HTMLDivElement | undefined
  createEffect(
    () => [
      props.chat.messages().at(-1)?.id,
      props.chat.sentTextNotLoadedYet(),
      props.chat.replyBeingWritten(),
      props.chat.replyState()._tag,
    ],
    () => {
      // Braces: in Chromium `scrollIntoView` gives a promise, which is no cleanup.
      endOfChat?.scrollIntoView({ block: "end" })
    },
  )
  const requirementOf = (id: RequirementId) =>
    props.requirements.find((requirement) => requirement.id === id)
  return (
    <div class="flex w-full max-w-3xl grow flex-col justify-end gap-4 py-6" aria-live="polite">
      <Show when={props.chat.hasOlderMessages()}>
        <Button variant="quiet" onClick={() => props.chat.showOlderMessages()}>
          Show earlier messages
        </Button>
      </Show>
      <For each={props.chat.messages()} keyed={(message) => message.id}>
        {(message) => (
          <ChatEntry project={props.project} message={message()} requirementOf={requirementOf} />
        )}
      </For>
      <Show when={props.chat.sentTextNotLoadedYet()}>
        {(text) => <TextMessage who="You" text={text()} fromUser />}
      </Show>
      <Show when={props.chat.replyBeingWritten() !== undefined}>
        <Show when={props.chat.replyBeingWritten()}>
          {(text) => <TextMessage who="Agent" text={text()} fromUser={false} />}
        </Show>
        <div class="flex items-center gap-2 text-xs text-zinc-500">
          <span>The agent is writing</span>
          <WritingDots />
          <Button variant="quiet" onClick={() => props.chat.stopReply()}>
            Stop
          </Button>
        </div>
      </Show>
      <ReplyThatDidNotFinish chat={props.chat} signInNotice={props.signInNotice} />
      <Show when={props.chat.failure()}>{(reason) => <AlertText>{reason()}</AlertText>}</Show>
      <div ref={(element) => (endOfChat = element)} />
    </div>
  )
}
