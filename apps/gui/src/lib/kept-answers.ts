import type { Effect } from "effect"
import { type Accessor, createContext, createMemo, from, useContext } from "solid-js"
import { askDaemon, type DaemonClient } from "./daemon-client.ts"

/** What a screen asks the daemon, such as "the requirements of this project". */
export interface DaemonQuestion<Answer> {
  /** The same key means the same question. */
  readonly key: string
  readonly ask: (daemon: DaemonClient) => Effect.Effect<Answer, unknown>
  /** For a slow question: how long its answer counts as new, so that nobody asks again. */
  readonly answerIsNewForMillis?: number
  /** `false` for an answer that the next screen must not show. Every answer is kept without it. */
  isWorthKeeping?(answer: Answer): boolean
}

/** The newest answer to each question, for as long as the page is connected. */
export interface KeptAnswers {
  /** The newest answer that arrived, also an old one. */
  readonly keptAnswerTo: <Answer>(
    question: DaemonQuestion<Answer>,
  ) => { readonly answer: Answer } | undefined
  /** Asks the daemon and keeps the answer. An answer that still counts as new is not asked again. */
  readonly askUnlessNew: <Answer>(question: DaemonQuestion<Answer>) => Promise<Answer>
  /** Asks before a screen needs the answer. A failure says nothing: the screen asks again. */
  readonly preload: (question: DaemonQuestion<unknown>) => void
}

interface AskedQuestion {
  readonly askedAt: number
  readonly nextAnswer: Promise<unknown>
  readonly isWaiting: boolean
  readonly kept: { readonly answer: unknown } | undefined
}

export function createKeptAnswers(daemon: DaemonClient, now: () => number = Date.now): KeptAnswers {
  const askedQuestions = new Map<string, AskedQuestion>()

  const answerIsNew = (
    asked: AskedQuestion,
    { answerIsNewForMillis = 0 }: DaemonQuestion<unknown>,
  ) => now() - asked.askedAt < answerIsNewForMillis

  const ask = <Answer>(question: DaemonQuestion<Answer>): Promise<Answer> => {
    const nextAnswer = askDaemon(question.ask(daemon))
    askedQuestions.set(question.key, {
      askedAt: now(),
      nextAnswer,
      isWaiting: true,
      kept: askedQuestions.get(question.key)?.kept,
    })
    const nobodyAskedLater = () => askedQuestions.get(question.key)?.nextAnswer === nextAnswer
    const forget = () => {
      if (nobodyAskedLater()) askedQuestions.delete(question.key)
    }
    const keep = (answer: Answer) => {
      if (question.isWorthKeeping?.(answer) === false) return forget()
      const asked = askedQuestions.get(question.key)
      if (asked === undefined || !nobodyAskedLater()) return
      askedQuestions.set(question.key, { ...asked, isWaiting: false, kept: { answer } })
    }
    nextAnswer.then(keep, forget)
    return nextAnswer
  }

  return {
    keptAnswerTo: <Answer>(question: DaemonQuestion<Answer>) =>
      askedQuestions.get(question.key)?.kept as { readonly answer: Answer } | undefined,
    askUnlessNew: <Answer>(question: DaemonQuestion<Answer>) => {
      const asked = askedQuestions.get(question.key)
      return asked !== undefined && answerIsNew(asked, question)
        ? (asked.nextAnswer as Promise<Answer>)
        : ask(question)
    },
    preload: (question) => {
      const asked = askedQuestions.get(question.key)
      if (asked !== undefined && (asked.isWaiting || answerIsNew(asked, question))) return
      ask(question).catch(() => undefined)
    },
  }
}

/** The kept answers, for every screen under `ConnectionGate`. */
export const KeptAnswersContext = createContext<KeptAnswers>()

/** The kept answers. Only under `ConnectionGate`, which provides them. */
export const useKeptAnswers = (): KeptAnswers => useContext(KeptAnswersContext)

const keptAnswerThenNewOne = <Answer>(keptAnswer: Answer, newAnswer: Promise<Answer>) =>
  from<Answer>((show, fail) => {
    show(keptAnswer)
    newAnswer.then(show, fail)
    return () => undefined
  })

/**
 * The answer that a screen shows. It shows a kept answer at once and the daemon's new answer when it
 * comes (stale-while-revalidate). With no kept answer it waits: read it under `Loading`.
 *
 * It asks again when a signal that `question` reads changes. For the same question it then keeps
 * the answer on screen until the new one comes, so that a change that the user saved never shows
 * its old value.
 */
export function createAnswerOnScreen<Answer>(
  question: Accessor<DaemonQuestion<Answer>>,
): Accessor<Answer> {
  const keptAnswers = useKeptAnswers()
  let keyOnScreen: string | undefined
  return createMemo<Answer>(() => {
    const asked = question()
    const isOnScreen = keyOnScreen === asked.key
    keyOnScreen = asked.key
    const kept = isOnScreen ? undefined : keptAnswers.keptAnswerTo(asked)
    const newAnswer = keptAnswers.askUnlessNew(asked)
    return kept === undefined ? newAnswer : keptAnswerThenNewOne(kept.answer, newAnswer)
  })
}
