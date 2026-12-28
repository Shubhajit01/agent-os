import type { Effect } from "effect"
import { askDaemon } from "./daemon-client.ts"
import { daemonErrorMessage } from "./daemon-error-message.ts"
import type { ExpectedChange } from "./expected-changes.ts"
import { useDaemonClientForChanges, useKeptAnswers } from "./kept-answers.ts"
import { useNoticeQueue } from "./notice-queue.ts"

export interface InstantChange {
  /** What the screens show from the press on. */
  readonly expectedChanges: ReadonlyArray<ExpectedChange>
  readonly save: Effect.Effect<unknown, unknown>
  /** The old values are back on the screens. `reason` is a sentence for the user. */
  readonly whenNotSaved: (reason: string) => void
}

/**
 * Shows the result of a press at once, and saves it. When the save fails, the old values come back.
 * The changes of one caller are saved in the order of the presses.
 */
export function createInstantChanges() {
  const daemon = useDaemonClientForChanges()
  const keptAnswers = useKeptAnswers()
  const notices = useNoticeQueue()
  let lastSave: Promise<void> = Promise.resolve()

  const changeAtOnce = ({ expectedChanges, save, whenNotSaved }: InstantChange) => {
    const onScreen = keptAnswers.expectedChanges.show(expectedChanges)
    const saveAfterTheLastOne = async () => {
      await lastSave
      try {
        await askDaemon(save)
        onScreen.areSaved(keptAnswers.newestAskNumber())
      } catch (error) {
        onScreen.takeBack()
        whenNotSaved(daemonErrorMessage(error))
      }
    }
    lastSave = saveAfterTheLastOne()
  }

  /** For a change whose place on the screen is gone, or has no room for a reason. */
  const showNoticeWhenNotSaved = (title: string) => (reason: string) => {
    notices.show({ kind: "Problem", title, description: reason })
  }

  return { daemon, changeAtOnce, showNoticeWhenNotSaved }
}
