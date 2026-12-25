import { type Accessor, createSignal } from "solid-js"

export interface Confirmation {
  /** The action that waits for a second press, by its key; `undefined` when none waits. */
  readonly waitingForSecondPress: Accessor<string | undefined>
  /** First press: ask again. Second press on the same key: do it. */
  readonly press: (key: string, action: () => void) => void
  readonly cancel: () => void
}

/** Two presses for an action that cannot be undone, such as Forget or Disconnect. */
export function createConfirmation(): Confirmation {
  const [waitingForSecondPress, setWaitingForSecondPress] = createSignal<string | undefined>(
    undefined,
  )
  return {
    waitingForSecondPress,
    press: (key, action) => {
      if (waitingForSecondPress() !== key) {
        setWaitingForSecondPress(() => key)
        return
      }
      setWaitingForSecondPress(undefined)
      action()
    },
    cancel: () => setWaitingForSecondPress(undefined),
  }
}
