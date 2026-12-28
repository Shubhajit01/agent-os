import { createSignal } from "solid-js"
import type { AnswerFromDaemon, DaemonQuestion } from "./kept-answers.ts"

/** How a press changes the answer to one question. Screens show it before the daemon saved it. */
export interface ExpectedChange {
  readonly questionKey: string
  readonly change: (answer: unknown) => unknown
}

/**
 * `change` gives the answer after the press. It can also run on an answer that has the change
 * already, so doing it twice must give the same.
 */
export const expectedChangeOf = <Answer>(
  question: DaemonQuestion<Answer>,
  change: (answer: Answer) => Answer,
): ExpectedChange => ({
  questionKey: question.key,
  change: change as (answer: unknown) => unknown,
})

/** The changes of one press on the screens: the save ends in one of the two ways. */
export interface ChangesOnScreen {
  /** The daemon has them now. Only answers up to ask number `newestAskNumber` can lack them. */
  readonly areSaved: (newestAskNumber: number) => void
  /** The save failed: the screens show the old values again. */
  readonly takeBack: () => void
}

export interface ExpectedChanges {
  readonly show: (changes: ReadonlyArray<ExpectedChange>) => ChangesOnScreen
  /** The answer with the changes that it does not have yet. The same object when it has all. */
  readonly answerWithChanges: <Answer>(arrived: AnswerFromDaemon<Answer>) => Answer
}

interface ShownChange extends ExpectedChange {
  /** Later answers have the change. No limit while the daemon saves it. */
  readonly newestAskWithoutIt: number
}

/**
 * Decision: a saved change stays in the list. A screen can show an answer from before the save for
 * long, and one small entry for each press costs nothing.
 */
export function createExpectedChanges(): ExpectedChanges {
  const [shownChanges, setShownChanges] = createSignal<ReadonlyArray<ShownChange>>([])
  return {
    show: (changes) => {
      const whileSaving = changes.map(
        (change): ShownChange => ({ ...change, newestAskWithoutIt: Number.POSITIVE_INFINITY }),
      )
      const isFromThisPress = (change: ShownChange) => whileSaving.includes(change)
      setShownChanges((shown) => [...shown, ...whileSaving])
      return {
        areSaved: (newestAskNumber) =>
          setShownChanges((shown) =>
            shown.map((change) =>
              isFromThisPress(change) ? { ...change, newestAskWithoutIt: newestAskNumber } : change,
            ),
          ),
        takeBack: () =>
          setShownChanges((shown) => shown.filter((change) => !isFromThisPress(change))),
      }
    },
    answerWithChanges: <Answer>({ questionKey, askNumber, answer }: AnswerFromDaemon<Answer>) =>
      shownChanges()
        .filter(
          (shown) => shown.questionKey === questionKey && askNumber <= shown.newestAskWithoutIt,
        )
        .reduce<unknown>((changed, { change }) => change(changed), answer) as Answer,
  }
}
