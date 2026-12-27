import type { Discussion, DiscussionAnswer, ProjectId } from "@agent-os/domain"
import { type Accessor, createSignal } from "solid-js"
import { askDaemon } from "@/lib/daemon-client.ts"
import { useDaemonClientForChanges } from "@/lib/kept-answers.ts"

/** Where the user's answer to one question is. */
export type AnswerState =
  | { readonly _tag: "Writing" }
  | { readonly _tag: "Sending" }
  | { readonly _tag: "SendFailed"; readonly reason: string }

export interface QuestionAnswer {
  readonly answerText: Accessor<string>
  readonly answerState: Accessor<AnswerState>
  readonly changeAnswerText: (text: string) => void
  /** Sends the answer. Home loads again when the daemon reports the change. */
  readonly sendAnswer: () => Promise<void>
}

/** The answer box of one open question. */
export function createQuestionAnswer(project: ProjectId, discussion: Discussion): QuestionAnswer {
  const daemon = useDaemonClientForChanges()
  const [answerText, setAnswerText] = createSignal("")
  const [answerState, setAnswerState] = createSignal<AnswerState>({ _tag: "Writing" })

  const sendAnswer = async () => {
    const answer = answerText().trim()
    if (answer === "" || answerState()._tag === "Sending") return
    setAnswerState({ _tag: "Sending" })
    try {
      await askDaemon(
        daemon["discussion.answer"]({
          project,
          discussion: discussion.id,
          answer: answer as DiscussionAnswer,
        }),
      )
      setAnswerState({ _tag: "Writing" })
    } catch (error) {
      setAnswerState({ _tag: "SendFailed", reason: String(error) })
    }
  }

  return { answerText, answerState, changeAnswerText: setAnswerText, sendAnswer }
}
