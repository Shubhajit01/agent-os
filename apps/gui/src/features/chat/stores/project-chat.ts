import type {
  AgentEffortLimit,
  AgentModelChoice,
  ModelSettingsOfRequirement,
  ProjectChatMessage,
  ProjectChatMessageId,
  ProjectChatReplyState,
  ProjectChatText,
  ProjectId,
  RequirementId,
} from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createEffect, createMemo, createSignal, onSettled } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorMessage } from "@/lib/daemon-error-message.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"
import type { ProjectChatData } from "../api/project-chat.ts"
import {
  joinOlderAndNewestMessages,
  keepEveryLoadedMessage,
  lastMessageHasItsReply,
  onlyDraftStartedAfter,
} from "../utils/chat-messages.ts"

export interface ProjectChatStore {
  readonly draftText: Accessor<string>
  readonly changeDraftText: (text: string) => void
  /** The model and highest effort of the chat. Not set: the agent's setting from Settings. */
  readonly chosenModelSettings: Accessor<ModelSettingsOfRequirement>
  readonly chooseModelChoice: (modelChoice: AgentModelChoice) => void
  readonly chooseEffortLimit: (effortLimit: AgentEffortLimit) => void
  /** Every loaded message, oldest first. */
  readonly messages: Accessor<ReadonlyArray<ProjectChatMessage>>
  readonly hasOlderMessages: Accessor<boolean>
  readonly showOlderMessages: () => void
  /** The user's message that the daemon stored and the loaded chat does not show yet. */
  readonly sentTextNotLoadedYet: Accessor<string | undefined>
  /** The reply as the agent writes it. `undefined` once the loaded chat holds it. */
  readonly replyBeingWritten: Accessor<string | undefined>
  readonly agentIsWriting: Accessor<boolean>
  readonly replyState: Accessor<ProjectChatReplyState>
  readonly canSend: Accessor<boolean>
  readonly sendMessage: () => void
  readonly tryReplyAgain: () => void
  readonly stopReply: () => void
  /** Why the last press did not work. */
  readonly failure: Accessor<string | undefined>
}

/**
 * The chat of one project. `openDraft` opens the panel of the one draft that the reply to this
 * tab's message started, unless the user writes the next message then. The caller skips it while
 * another panel is open.
 */
export function createProjectChatStore(
  project: ProjectId,
  data: Accessor<ProjectChatData>,
  openDraft: (requirement: RequirementId) => void,
): ProjectChatStore {
  const daemon = useDaemonClient()
  const daemonForChanges = useDaemonClientForChanges()
  const [draftText, setDraftText] = createSignal("")
  const [chosenModelSettings, setChosenModelSettings] = createSignal<ModelSettingsOfRequirement>({})
  const [olderMessages, setOlderMessages] = createSignal<ReadonlyArray<ProjectChatMessage>>([])
  const [olderBefore, setOlderBefore] = createSignal<ProjectChatMessageId | "noOlder">()
  const [replyState, setReplyState] = createSignal<ProjectChatReplyState>({
    _tag: "WaitingForUserMessage",
  })
  /** Stays after the agent ends, until the loaded chat holds the reply. */
  const [writtenReply, setWrittenReply] = createSignal<string>()
  const [sentMessage, setSentMessage] = createSignal<ProjectChatMessage>()
  const [isSending, setIsSending] = createSignal(false)
  const [failure, setFailure] = createSignal<string>()
  /** The message of this tab whose draft is not opened yet. */
  let messageThatMayStartADraft: ProjectChatMessageId | undefined

  const messages = createMemo<ReadonlyArray<ProjectChatMessage>>((shown) =>
    keepEveryLoadedMessage(olderMessages(), shown ?? [], data().page.messages),
  )
  /** Of the first load: from then on, the store keeps every message that the newest page drops. */
  const olderBeforeFirstLoad = createMemo<ProjectChatMessageId | "noOlder">(
    (first) => first ?? data().page.olderMessagesBefore ?? "noOlder",
  )
  const nextOlderPageBefore = () => olderBefore() ?? olderBeforeFirstLoad()

  const sentTextNotLoadedYet = () => {
    const sent = sentMessage()
    if (sent === undefined || sent.content._tag !== "UserMessage") return undefined
    return messages().some(({ id }) => id === sent.id) ? undefined : sent.content.text
  }

  const loadedChatHoldsTheReply = () =>
    sentTextNotLoadedYet() === undefined && lastMessageHasItsReply(messages())

  const replyBeingWritten = () => {
    if (replyState()._tag === "ReplyDidNotFinish" || loadedChatHoldsTheReply()) return undefined
    return writtenReply()
  }

  const showReplyState = (state: ProjectChatReplyState) => {
    if (state._tag === "AgentWritingReply") setWrittenReply(state.textSoFar)
    setReplyState(state)
  }

  const sayWhyItFailed = (error: unknown) => setFailure(daemonErrorMessage(error))

  const sendMessage = async () => {
    const text = draftText().trim()
    if (text === "" || isSending()) return
    setIsSending(true)
    setFailure(undefined)
    setDraftText("")
    setWrittenReply(undefined)
    try {
      const sent = await askDaemon(
        daemonForChanges["projectChat.send"]({
          project,
          text: text as ProjectChatText,
          ...chosenModelSettings(),
        }),
      )
      setSentMessage(sent)
      messageThatMayStartADraft = sent.id
    } catch (error) {
      setDraftText((writtenMeanwhile) => writtenMeanwhile || text)
      sayWhyItFailed(error)
    }
    setIsSending(false)
  }

  const tryReplyAgain = async () => {
    setFailure(undefined)
    setWrittenReply(undefined)
    await askDaemon(daemonForChanges["projectChat.tryReplyAgain"]({ project })).catch(
      sayWhyItFailed,
    )
  }

  const showOlderMessages = async () => {
    const before = nextOlderPageBefore()
    if (before === "noOlder") return
    try {
      const page = await askDaemon(daemon["projectChat.messages"]({ project, before }))
      setOlderMessages((older) => joinOlderAndNewestMessages(page.messages, older))
      setOlderBefore(page.olderMessagesBefore ?? "noOlder")
    } catch (error) {
      sayWhyItFailed(error)
    }
  }

  /** After the reply ends, so that a second draft of the same reply is seen. */
  const draftToOpen = createMemo(() => {
    const loaded = messages()
    const isWriting = replyState()._tag === "AgentWritingReply"
    if (messageThatMayStartADraft === undefined || isWriting) return undefined
    if (!lastMessageHasItsReply(loaded)) return undefined
    return onlyDraftStartedAfter(loaded, messageThatMayStartADraft)
  })
  createEffect(draftToOpen, (draft) => {
    if (draft === undefined) return
    messageThatMayStartADraft = undefined
    if (draftText().trim() === "") openDraft(draft)
  })

  onSettled(() => {
    const watching = Effect.runFork(
      daemon["projectChat.watchReply"]({ project }).pipe(
        Stream.runForEach((state) => Effect.sync(() => showReplyState(state))),
        Effect.catchCause((cause) => Effect.logWarning("The reply is not watched", cause)),
      ),
    )
    return () => {
      Effect.runFork(Fiber.interrupt(watching))
    }
  })

  return {
    draftText,
    changeDraftText: setDraftText,
    chosenModelSettings,
    chooseModelChoice: (modelChoice) =>
      setChosenModelSettings((chosen) => ({ ...chosen, modelChoice })),
    chooseEffortLimit: (effortLimit) =>
      setChosenModelSettings((chosen) => ({ ...chosen, effortLimit })),
    messages,
    hasOlderMessages: () => nextOlderPageBefore() !== "noOlder",
    showOlderMessages: () => void showOlderMessages(),
    sentTextNotLoadedYet,
    replyBeingWritten,
    agentIsWriting: () => replyState()._tag === "AgentWritingReply",
    replyState,
    canSend: () =>
      draftText().trim() !== "" && !isSending() && replyState()._tag !== "AgentWritingReply",
    sendMessage: () => void sendMessage(),
    tryReplyAgain: () => void tryReplyAgain(),
    stopReply: () =>
      void askDaemon(daemonForChanges["projectChat.stopReply"]({ project })).catch(sayWhyItFailed),
    failure,
  }
}
