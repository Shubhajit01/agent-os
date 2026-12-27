import type { PermissionAnswer, PermissionRequestId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where the user's answer to one waiting tool call is. */
export type ToolCallAnswerState =
  | { readonly _tag: "WaitingForTheUser" }
  | { readonly _tag: "Sending" }
  | { readonly _tag: "Sent" }
  | { readonly _tag: "SendFailed"; readonly reason: string }

export interface ToolCallAnswer {
  readonly answerState: Accessor<ToolCallAnswerState>
  /** `permission.answer`. The request leaves the list when the daemon reports it. */
  readonly sendAnswer: (answer: PermissionAnswer) => void
}

/** The answer buttons of one tool call that waits for the user. */
export function createToolCallAnswer(request: PermissionRequestId): ToolCallAnswer {
  const daemon = useDaemonClientForChanges()
  const [answerState, setAnswerState] = createSignal<ToolCallAnswerState>({
    _tag: "WaitingForTheUser",
  })
  return {
    answerState,
    sendAnswer: (answer) => {
      setAnswerState({ _tag: "Sending" })
      askDaemon(daemon["permission.answer"]({ request, answer })).then(
        () => setAnswerState({ _tag: "Sent" }),
        (error: unknown) => setAnswerState({ _tag: "SendFailed", reason: String(error) }),
      )
    },
  }
}
