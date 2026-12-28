import { Effect, Equal, Stream } from "effect"
import { type Accessor, createContext, createMemo, from, useContext } from "solid-js"
import { askDaemon, type DaemonClient, useDaemonClient } from "./daemon-client.ts"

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
  /** The answer that the daemon was asked for and did not give yet, such as of a preload. */
  readonly runningAnswerTo: <Answer>(
    question: DaemonQuestion<Answer>,
  ) => Promise<Answer> | undefined
  /** Asks the daemon and keeps the answer. An answer that still counts as new is not asked again. */
  readonly askUnlessNew: <Answer>(question: DaemonQuestion<Answer>) => Promise<Answer>
  /** Asks before a screen needs the answer. A failure says nothing: the screen asks again. */
  readonly preload: (question: DaemonQuestion<unknown>) => void
  /**
   * From now on, these questions (and no others) have an answer before a screen needs it: it asks
   * the ones with no answer soon, and each of them again after a change.
   */
  readonly keepReady: (questions: ReadonlyArray<DaemonQuestion<unknown>>) => void
  /**
   * After a change that the user made: no screen shows an answer from before it. Only the answers to
   * slow questions stay. The questions that are kept ready are asked again at once.
   */
  readonly forgetAfterChange: () => void
}

interface AskedQuestion {
  readonly askedAt: number
  readonly nextAnswer: Promise<unknown>
  readonly isWaiting: boolean
  readonly isSlowToAnswer: boolean
  readonly kept: { readonly answer: unknown } | undefined
}

export function createKeptAnswers(daemon: DaemonClient, now: () => number = Date.now): KeptAnswers {
  const askedQuestions = new Map<string, AskedQuestion>()
  let questionsKeptReady: ReadonlyArray<DaemonQuestion<unknown>> = []
  let startedRounds = 0

  const answerIsNew = (
    asked: AskedQuestion,
    { answerIsNewForMillis = 0 }: DaemonQuestion<unknown>,
  ) => now() - asked.askedAt < answerIsNewForMillis

  /** The same object when nothing changed, so that a screen does not draw itself again. */
  const keptAnswerIfNothingChanged = <Answer>(question: DaemonQuestion<Answer>, answer: Answer) => {
    const kept = askedQuestions.get(question.key)?.kept as { readonly answer: Answer } | undefined
    return kept !== undefined && Equal.equals(kept.answer, answer) ? kept.answer : answer
  }

  const ask = <Answer>(question: DaemonQuestion<Answer>): Promise<Answer> => {
    const nextAnswer = askDaemon(question.ask(daemon)).then((answer) =>
      keptAnswerIfNothingChanged(question, answer),
    )
    askedQuestions.set(question.key, {
      askedAt: now(),
      nextAnswer,
      isWaiting: true,
      isSlowToAnswer: question.answerIsNewForMillis !== undefined,
      kept: askedQuestions.get(question.key)?.kept,
    })
    const nobodyAskedLater = () => askedQuestions.get(question.key)?.nextAnswer === nextAnswer
    const forgetThisAnswer = () => {
      if (nobodyAskedLater()) askedQuestions.delete(question.key)
    }
    const keep = (answer: Answer) => {
      if (question.isWorthKeeping?.(answer) === false) return forgetThisAnswer()
      const asked = askedQuestions.get(question.key)
      if (asked === undefined || !nobodyAskedLater()) return
      askedQuestions.set(question.key, { ...asked, isWaiting: false, kept: { answer } })
    }
    nextAnswer.then(keep, forgetThisAnswer)
    return nextAnswer
  }

  const waitForTheOpenPage = () =>
    Promise.allSettled(
      [...askedQuestions.values()]
        .filter(({ isWaiting, isSlowToAnswer }) => isWaiting && !isSlowToAnswer)
        .map(({ nextAnswer }) => nextAnswer),
    )

  /** One at a time and after the open page, which must not wait longer for its own answers. */
  const askQuestionsKeptReady = async () => {
    startedRounds += 1
    const thisRound = startedRounds
    const questions = questionsKeptReady
    await waitForTheOpenPage()
    for (const question of questions) {
      const aNewerRoundStarted = startedRounds !== thisRound
      if (aNewerRoundStarted) return
      if (!askedQuestions.has(question.key)) await ask(question).catch(() => undefined)
    }
  }

  return {
    keptAnswerTo: <Answer>(question: DaemonQuestion<Answer>) =>
      askedQuestions.get(question.key)?.kept as { readonly answer: Answer } | undefined,
    runningAnswerTo: <Answer>(question: DaemonQuestion<Answer>) => {
      const asked = askedQuestions.get(question.key)
      return asked?.isWaiting ? (asked.nextAnswer as Promise<Answer>) : undefined
    },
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
    keepReady: (questions) => {
      questionsKeptReady = questions
      void askQuestionsKeptReady()
    },
    forgetAfterChange: () => {
      for (const [key, { isSlowToAnswer }] of askedQuestions) {
        if (!isSlowToAnswer) askedQuestions.delete(key)
      }
      void askQuestionsKeptReady()
    },
  }
}

/** The kept answers, for every screen under `ConnectionGate`. */
export const KeptAnswersContext = createContext<KeptAnswers>()

/** The kept answers. Only under `ConnectionGate`, which provides them. */
export const useKeptAnswers = (): KeptAnswers => useContext(KeptAnswersContext)

type DaemonCall = Effect.Effect<unknown, unknown> | Stream.Stream<unknown, unknown>

/** The same daemon client, but `afterEachCall` runs when a call ends, before its caller goes on. */
export const daemonClientWith = (afterEachCall: () => void, daemon: DaemonClient): DaemonClient =>
  new Proxy(daemon, {
    get: (client, rpc) => {
      const callDaemon = Reflect.get(client, rpc) as (...payload: Array<unknown>) => DaemonCall
      return (...payload: Array<unknown>): DaemonCall => {
        const call = callDaemon(...payload)
        const end = Effect.sync(afterEachCall)
        return Effect.isEffect(call) ? Effect.ensuring(call, end) : Stream.ensuring(call, end)
      }
    },
  })

/**
 * The daemon client for what the user changes. Every change goes through it, so that no screen shows
 * an answer from before the change.
 */
export const useDaemonClientForChanges = (): DaemonClient => {
  const keptAnswers = useKeptAnswers()
  return daemonClientWith(() => keptAnswers.forgetAfterChange(), useDaemonClient())
}

/** Shows what is there first: the kept answer, then the running one, and at the end the new one. */
const earlierAnswersThenNewOne = <Answer>(answers: {
  readonly kept: { readonly answer: Answer } | undefined
  readonly running: Promise<Answer> | undefined
  readonly newest: Promise<Answer>
}) =>
  from<Answer>((show, fail) => {
    let newestIsHere = false
    const showUnlessNewestIsHere = (answer: Answer) => {
      if (!newestIsHere) show(answer)
    }
    if (answers.kept !== undefined) show(answers.kept.answer)
    answers.running?.then(showUnlessNewestIsHere, () => undefined)
    answers.newest.then((answer) => {
      newestIsHere = true
      show(answer)
    }, fail)
    return () => undefined
  })

/**
 * The answer that a screen shows. It shows a kept answer at once, and the daemon's new answer when it
 * comes (stale-while-revalidate). A preload that still runs shows too, once it ends. With no answer
 * yet it waits: read it under `Loading`.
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
    if (isOnScreen) return keptAnswers.askUnlessNew(asked)
    const kept = keptAnswers.keptAnswerTo(asked)
    const running = keptAnswers.runningAnswerTo(asked)
    return earlierAnswersThenNewOne({ kept, running, newest: keptAnswers.askUnlessNew(asked) })
  })
}
