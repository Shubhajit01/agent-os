import type { DiscussionAnswer, DiscussionId, ProjectId, RequirementId } from "@agent-os/domain"
import { createSignal } from "solid-js"
import { createInstantChanges } from "@/lib/instant-change.ts"
import { withoutOpenQuestion } from "../utils/expected-requirements.ts"

export interface QuestionAnswers {
  readonly answerTextOf: (question: DiscussionId) => string
  readonly changeAnswerText: (question: DiscussionId, text: string) => void
  /**
   * `discussion.answer`. The question leaves the panel at once. When the answer was not sent, the
   * question is back with its text.
   */
  readonly sendAnswer: (question: DiscussionId) => void
}

/** Kept while the app is open: an answer can fail to save after the user closed the panel. */
const [answerTexts, setAnswerTexts] = createSignal<ReadonlyMap<DiscussionId, string>>(new Map())

/** The answer boxes of the open questions of one requirement. */
export function createQuestionAnswers(
  project: ProjectId,
  requirement: RequirementId,
): QuestionAnswers {
  const { daemon, changeAtOnce, showNoticeWhenNotSaved } = createInstantChanges()
  const answerTextOf = (question: DiscussionId) => answerTexts().get(question) ?? ""
  return {
    answerTextOf,
    changeAnswerText: (question, text) =>
      setAnswerTexts((texts) => new Map(texts).set(question, text)),
    sendAnswer: (question) => {
      const answer = answerTextOf(question).trim()
      if (answer === "") return
      changeAtOnce({
        expectedChanges: withoutOpenQuestion(project, requirement, question),
        save: daemon["discussion.answer"]({
          project,
          discussion: question,
          answer: answer as DiscussionAnswer,
        }),
        whenNotSaved: showNoticeWhenNotSaved("The agent did not get your answer"),
      })
    },
  }
}
