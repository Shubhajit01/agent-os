import type { DaemonEvent } from "@agent-os/domain"
import { Effect, Equal, Stream } from "effect"
import { type Accessor, createContext, createMemo, createSignal, from, useContext } from "solid-js"
import { changesTheState } from "./daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "./daemon-client.ts"
import { createExpectedChanges, type ExpectedChanges } from "./expected-changes.ts"
import { createSharedReads } from "./shared-reads.ts"

/** What a screen asks the daemon, such as "the requirements of this project". */
export interface DaemonQuestion<Answer> {
  /** The same key means the same question. */
  readonly key: string
  readonly ask: (daemon: DaemonClient) => Effect.Effect<Answer, unknown>
  /** For a slow question: how long its answer counts as new, so that nobody asks again. */
  readonly answerIsNewForMillis?: number
  /**
   * For a slow question: what the daemon saved of an earlier answer, if it has one. A screen shows
   * it until the answer comes, when `keepSavedAnswer` got it before.
   */
  readonly askSaved?: (daemon: DaemonClient) => Effect.Effect<Answer | undefined, unknown>
  /** `false` for an answer that the next screen must not show. Every answer is kept without it. */
  isWorthKeeping?(answer: Answer): boolean
}

/** An answer, and when it was asked: a higher `askNumber` was asked later. */
export interface AnswerFromDaemon<Answer> {
  readonly questionKey: string
  readonly askNumber: number
  readonly answer: Answer
}

/** The newest answer to each question, for as long as the page is connected. */
export interface KeptAnswers {
  /** The newest answer that arrived, also an old one. */
  readonly keptAnswerTo: <Answer>(
    question: DaemonQuestion<Answer>,
  ) => AnswerFromDaemon<Answer> | undefined
  /** The answer that the daemon was asked for and did not give yet, such as of a preload. */
  readonly runningAnswerTo: <Answer>(
    question: DaemonQuestion<Answer>,
  ) => Promise<AnswerFromDaemon<Answer>> | undefined
  /** The daemon client that shares its reads (`shared-reads.ts`), for what is not kept here. */
  readonly daemonWithSharedReads: DaemonClient
  /** Asks the daemon and keeps the answer. An answer that still counts as new is not asked again. */
  readonly askUnlessNew: <Answer>(
    question: DaemonQuestion<Answer>,
  ) => Promise<AnswerFromDaemon<Answer>>
  /**
   * Keeps what the daemon saved of an earlier answer (`askSaved`), unless a newer one is kept. Then
   * `keptAnswerTo` has it at once. It says nothing when the daemon cannot say.
   */
  readonly keepSavedAnswer: (question: DaemonQuestion<unknown>) => Promise<void>
  /** The number of the last question to the daemon. */
  readonly newestAskNumber: () => number
  /** What the user changed and the kept answers may not have yet. */
  readonly expectedChanges: ExpectedChanges
  /** Asks before a screen needs the answer. A failure says nothing: the screen asks again. */
  readonly preload: (question: DaemonQuestion<unknown>) => void
  /**
   * From now on, these questions (and no others) have an answer before a screen needs it: it asks
   * the ones with no answer soon, and each of them again after a change.
   */
  readonly keepReady: (
    questions: ReadonlyArray<DaemonQuestion<unknown>>,
    askedAgainAfterEvents?: ReadonlyArray<DaemonQuestion<unknown>>,
  ) => void
  /** Call for each event of `daemon.watch`, before a screen asks again because of it. */
  readonly forgetWhatTheEventChanged: (event: DaemonEvent) => void
  /** Asks the second list of `keepReady` again, so that no tab opens with a state from before. */
  readonly askAgainAfterEvents: () => void
  /**
   * After a change that the user made: no screen shows an answer from before it. Only the answers to
   * slow questions stay. The questions that are kept ready are asked again at once.
   */
  readonly forgetAfterChange: () => void
}

interface AskedQuestion {
  readonly askNumber: number
  readonly askedAt: number
  readonly nextAnswer: Promise<AnswerFromDaemon<unknown>>
  readonly isWaiting: boolean
  readonly isSlowToAnswer: boolean
  readonly kept: AnswerFromDaemon<unknown> | undefined
}

export function createKeptAnswers(daemon: DaemonClient, now: () => number = Date.now): KeptAnswers {
  const askedQuestions = new Map<string, AskedQuestion>()
  let questionsKeptReady: ReadonlyArray<DaemonQuestion<unknown>> = []
  let questionsAskedAgainAfterEvents: ReadonlyArray<DaemonQuestion<unknown>> = []
  /** A question that was last asked up to this number is older than the newest event. */
  let newestAskBeforeEvents = 0
  let keysOfOldAnswers = new Set<string>()
  let startedRounds = 0
  let newestAskNumber = 0
  const expectedChanges = createExpectedChanges()
  const savedAnswers = new Map<string, AnswerFromDaemon<unknown>>()
  /** A saved answer is older than each answer that arrived, so it must not come back after one. */
  const keysWithArrivedAnswer = new Set<string>()
  const sharedReads = createSharedReads(daemon, now)

  const answerIsNew = (
    asked: AskedQuestion,
    { answerIsNewForMillis = 0 }: DaemonQuestion<unknown>,
  ) => now() - asked.askedAt < answerIsNewForMillis

  /** The same object when nothing changed, so that a screen does not draw itself again. */
  const keptAnswerIfNothingChanged = <Answer>(question: DaemonQuestion<Answer>, answer: Answer) => {
    const kept = askedQuestions.get(question.key)?.kept as AnswerFromDaemon<Answer> | undefined
    return kept !== undefined && Equal.equals(kept.answer, answer) ? kept.answer : answer
  }

  const ask = <Answer>(question: DaemonQuestion<Answer>): Promise<AnswerFromDaemon<Answer>> => {
    newestAskNumber += 1
    const askNumber = newestAskNumber
    const nextAnswer = askDaemon(question.ask(sharedReads.daemon)).then((answer) => ({
      questionKey: question.key,
      askNumber,
      answer: keptAnswerIfNothingChanged(question, answer),
    }))
    askedQuestions.set(question.key, {
      askedAt: now(),
      nextAnswer,
      isWaiting: true,
      isSlowToAnswer: question.answerIsNewForMillis !== undefined,
      askNumber,
      kept: askedQuestions.get(question.key)?.kept,
    })
    keysOfOldAnswers.delete(question.key)
    const nobodyAskedLater = () => askedQuestions.get(question.key)?.nextAnswer === nextAnswer
    const forgetThisAnswer = () => {
      if (nobodyAskedLater()) askedQuestions.delete(question.key)
    }
    const keep = (arrived: AnswerFromDaemon<Answer>) => {
      keysWithArrivedAnswer.add(question.key)
      savedAnswers.delete(question.key)
      if (question.isWorthKeeping?.(arrived.answer) === false) return forgetThisAnswer()
      const asked = askedQuestions.get(question.key)
      if (asked === undefined || !nobodyAskedLater()) return
      askedQuestions.set(question.key, { ...asked, isWaiting: false, kept: arrived })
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
      const isMissingOrOld = !askedQuestions.has(question.key) || keysOfOldAnswers.has(question.key)
      if (isMissingOrOld) await ask(question).catch(() => undefined)
    }
  }

  return {
    keptAnswerTo: <Answer>(question: DaemonQuestion<Answer>) =>
      (askedQuestions.get(question.key)?.kept ?? savedAnswers.get(question.key)) as
        | AnswerFromDaemon<Answer>
        | undefined,
    runningAnswerTo: <Answer>(question: DaemonQuestion<Answer>) => {
      const asked = askedQuestions.get(question.key)
      return asked?.isWaiting ? (asked.nextAnswer as Promise<AnswerFromDaemon<Answer>>) : undefined
    },
    askUnlessNew: <Answer>(question: DaemonQuestion<Answer>) => {
      const asked = askedQuestions.get(question.key)
      return asked !== undefined && answerIsNew(asked, question)
        ? (asked.nextAnswer as Promise<AnswerFromDaemon<Answer>>)
        : ask(question)
    },
    keepSavedAnswer: async (question) => {
      if (question.askSaved === undefined) return
      const answer = await askDaemon(question.askSaved(daemon)).catch(() => undefined)
      if (answer === undefined || keysWithArrivedAnswer.has(question.key)) return
      savedAnswers.set(question.key, { questionKey: question.key, askNumber: 0, answer })
    },
    newestAskNumber: () => newestAskNumber,
    expectedChanges,
    daemonWithSharedReads: sharedReads.daemon,
    preload: (question) => {
      const asked = askedQuestions.get(question.key)
      if (asked !== undefined && (asked.isWaiting || answerIsNew(asked, question))) return
      ask(question).catch(() => undefined)
    },
    keepReady: (questions, askedAgainAfterEvents = []) => {
      questionsKeptReady = questions
      questionsAskedAgainAfterEvents = askedAgainAfterEvents
      void askQuestionsKeptReady()
    },
    forgetWhatTheEventChanged: (event) => {
      sharedReads.forgetWhatTheEventChanged(event)
      if (changesTheState(event)) newestAskBeforeEvents = newestAskNumber
    },
    askAgainAfterEvents: () => {
      keysOfOldAnswers = new Set(
        questionsAskedAgainAfterEvents
          .map(({ key }) => key)
          .filter((key) => (askedQuestions.get(key)?.askNumber ?? 0) <= newestAskBeforeEvents),
      )
      // The open page asks first, in the flush that follows the change of the count.
      setTimeout(() => void askQuestionsKeptReady())
    },
    forgetAfterChange: () => {
      sharedReads.forgetAll()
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
  readonly kept: AnswerFromDaemon<Answer> | undefined
  readonly running: Promise<AnswerFromDaemon<Answer>> | undefined
  readonly newest: Promise<AnswerFromDaemon<Answer>>
}) =>
  from<AnswerFromDaemon<Answer>>((show, fail) => {
    let newestIsHere = false
    const showUnlessNewestIsHere = (answer: AnswerFromDaemon<Answer>) => {
      if (!newestIsHere) show(answer)
    }
    if (answers.kept !== undefined) show(answers.kept)
    answers.running?.then(showUnlessNewestIsHere, () => undefined)
    answers.newest.then((answer) => {
      newestIsHere = true
      show(answer)
    }, fail)
    return () => undefined
  })

interface AnswerOfOneWait<Answer> {
  readonly wait: string
  readonly arrived: AnswerFromDaemon<Answer>
}

/**
 * The answer that a screen shows. It shows a kept answer at once, and the daemon's new answer when it
 * comes (stale-while-revalidate). A preload that still runs shows too, once it ends. With no answer
 * yet it waits: read it under `Loading`. What the user just changed (`expected-changes.ts`) shows
 * on top of it.
 *
 * It asks again when a signal that `question` reads changes, and keeps the answer on screen until
 * the new one comes. After a save of this screen, `savedChangeCount` goes up: from then on it waits
 * for an answer from after the save, in the same transition, so that the old value never shows.
 *
 * Decision: an answer that arrived is read from a signal of its own, not from the memo that asks.
 * Solid holds back each change of a value that waits for an answer, so a press during a reload would
 * show only after it.
 */
export function createAnswerOnScreen<Answer>(
  question: Accessor<DaemonQuestion<Answer>>,
  savedChangeCount: Accessor<number> = () => 0,
): Accessor<Answer> {
  const keptAnswers = useKeptAnswers()
  const [newest, setNewest] = createSignal<AnswerOfOneWait<Answer> | undefined>()
  const currentWait = createMemo(() => `${savedChangeCount()} ${question().key}`)
  let keyOnScreen: string | undefined
  let askCount = 0

  const showWhenItArrives = (wait: string, answer: Promise<AnswerFromDaemon<Answer>>) => {
    askCount += 1
    const thisAsk = askCount
    const showUnlessAskedAgain = (shown: AnswerOfOneWait<Answer> | undefined) => {
      if (askCount === thisAsk) setNewest(shown)
    }
    answer.then(
      (arrived) => showUnlessAskedAgain({ wait, arrived }),
      () => showUnlessAskedAgain(undefined),
    )
  }

  const askedAnswer = createMemo<AnswerFromDaemon<Answer>>(() => {
    const asked = question()
    const wait = currentWait()
    const isOnScreen = keyOnScreen === asked.key
    keyOnScreen = asked.key
    const kept = keptAnswers.keptAnswerTo(asked)
    const running = keptAnswers.runningAnswerTo(asked)
    const newestAnswer = keptAnswers.askUnlessNew(asked)
    showWhenItArrives(wait, newestAnswer)
    return isOnScreen
      ? newestAnswer
      : earlierAnswersThenNewOne({ kept, running, newest: newestAnswer })
  })
  const arrivedAnswer = () => {
    const shown = newest()
    return shown?.wait === currentWait() ? shown.arrived : askedAnswer()
  }
  return createMemo(() => keptAnswers.expectedChanges.answerWithChanges(arrivedAnswer()))
}
