import type { ProjectId, RequirementId, RequirementMessageText } from "@agent-os/domain"
import { Cause, Effect, Fiber, Stream } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"
import { daemonErrorCodeIs } from "@/lib/daemon-error-code.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where the chat turn is. `messageCountBefore`: the saved messages when the user sent. */
export type ChatTurnState =
  | { readonly _tag: "WaitingForUser" }
  | {
      readonly _tag: "AgentWriting"
      readonly userText: string
      readonly replySoFar: string
      readonly messageCountBefore: number
    }
  /** The daemon saved the turn; the page shows it until the saved chat has loaded. */
  | {
      readonly _tag: "TurnSaved"
      readonly userText: string
      readonly reply: string
      readonly messageCountBefore: number
    }
  | { readonly _tag: "AgentNotSignedIn" }
  | { readonly _tag: "UsageLimitReached" }
  | { readonly _tag: "TurnFailed" }

/** The part of the turn the saved chat does not hold yet. `userText`: `undefined` once saved. */
export interface TurnNotLoadedYet {
  readonly userText: string | undefined
  readonly replyText: string
  readonly agentIsWriting: boolean
}

export interface RequirementChat {
  readonly draftText: Accessor<string>
  readonly changeDraftText: (text: string) => void
  readonly turnState: Accessor<ChatTurnState>
  /** Sends `text` (else the draft text) as one chat turn. */
  readonly sendMessage: (savedMessageCount: number, text?: string) => void
  /** The first turn of a draft, unless the daemon has a message of it already. */
  readonly startFirstTurn: (text: string) => void
  /** The turn to show under the saved chat, while the saved chat does not hold it. */
  readonly turnNotLoadedYet: (savedMessageCount: number) => TurnNotLoadedYet | undefined
}

const stateAfterFailedTurn = (error: unknown): ChatTurnState => {
  if (daemonErrorCodeIs(error, "AgentAuthRequired")) return { _tag: "AgentNotSignedIn" }
  if (daemonErrorCodeIs(error, "AgentUsageLimitReached")) return { _tag: "UsageLimitReached" }
  return { _tag: "TurnFailed" }
}

/** The chat of one draft requirement: the text the user writes, and the turn that streams. */
export function createRequirementChat(project: ProjectId, id: RequirementId): RequirementChat {
  const daemonForReading = useDaemonClient()
  const daemon = useDaemonClientForChanges()
  const [draftText, setDraftText] = createSignal("")
  const [turnState, setTurnState] = createSignal<ChatTurnState>({ _tag: "WaitingForUser" })
  let runningTurn: Fiber.Fiber<void, unknown> | undefined

  const streamOneTurn = (userText: string, messageCountBefore: number) =>
    daemon["requirement.chatTurn"]({
      project,
      requirement: id,
      text: userText as RequirementMessageText,
    }).pipe(
      Stream.runForEach((update) =>
        Effect.sync(() => {
          setTurnState(
            update._tag === "AgentWritingReply"
              ? { _tag: "AgentWriting", userText, replySoFar: update.textSoFar, messageCountBefore }
              : { _tag: "TurnSaved", userText, reply: update.turn.reply, messageCountBefore },
          )
        }),
      ),
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          setTurnState(stateAfterFailedTurn(Cause.squash(cause)))
          setDraftText((textWrittenMeanwhile) => textWrittenMeanwhile || userText)
        }),
      ),
    )

  const sendMessage = (savedMessageCount: number, text?: string) => {
    const userText = (text ?? draftText()).trim()
    if (userText === "" || turnState()._tag === "AgentWriting") return
    setDraftText("")
    setTurnState({
      _tag: "AgentWriting",
      userText,
      replySoFar: "",
      messageCountBefore: savedMessageCount,
    })
    runningTurn = Effect.runFork(streamOneTurn(userText, savedMessageCount))
  }

  let firstTurnWasAsked = false
  const startFirstTurn = async (text: string) => {
    if (firstTurnWasAsked) return
    firstTurnWasAsked = true
    try {
      // Asked now: the loaded chat can be from before a turn that another panel started.
      const saved = await askDaemon(
        daemonForReading["requirement.messages"]({ project, requirement: id }),
      )
      if (saved.length === 0) sendMessage(0, text)
    } catch (error) {
      setTurnState(stateAfterFailedTurn(error))
      setDraftText((textWrittenMeanwhile) => textWrittenMeanwhile || text)
    }
  }

  const turnNotLoadedYet = (savedMessageCount: number): TurnNotLoadedYet | undefined => {
    const state = turnState()
    if (state._tag !== "AgentWriting" && state._tag !== "TurnSaved") return undefined
    const userMessageIsSaved = savedMessageCount >= state.messageCountBefore + 1
    const replyIsSaved = savedMessageCount >= state.messageCountBefore + 2
    if (state._tag === "TurnSaved" && replyIsSaved) return undefined
    return {
      userText: userMessageIsSaved ? undefined : state.userText,
      replyText: state._tag === "AgentWriting" ? state.replySoFar : state.reply,
      agentIsWriting: state._tag === "AgentWriting",
    }
  }

  onSettled(() => () => {
    if (runningTurn !== undefined) Effect.runFork(Fiber.interrupt(runningTurn))
  })

  return {
    draftText,
    changeDraftText: setDraftText,
    turnState,
    sendMessage,
    startFirstTurn: (text) => void startFirstTurn(text),
    turnNotLoadedYet,
  }
}
