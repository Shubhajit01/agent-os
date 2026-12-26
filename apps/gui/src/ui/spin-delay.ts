import { type Accessor, createEffect, createSignal, onCleanup } from "solid-js"

/** How long work may take before it shows as pending: a local daemon most often answers sooner. */
export const PENDING_SHOW_DELAY_MS = 300
/** Once the pending look shows, it stays at least this long, so it does not blink. */
export const PENDING_SHOW_MINIMUM_MS = 400

/**
 * The timing of a delayed pending look, apart from Solid: `workStarted` and `workEnded` say what
 * the work does, and `showPendingLook` is called when the look changes.
 */
export function pendingLookTiming(showPendingLook: (shows: boolean) => void) {
  let isShown = false
  let shownAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const stopTimer = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  return {
    workStarted: () => {
      stopTimer()
      if (isShown) return
      timer = setTimeout(() => {
        isShown = true
        shownAt = Date.now()
        showPendingLook(true)
      }, PENDING_SHOW_DELAY_MS)
    },
    workEnded: () => {
      stopTimer()
      if (!isShown) return
      const shownFor = Date.now() - shownAt
      timer = setTimeout(
        () => {
          isShown = false
          showPendingLook(false)
        },
        Math.max(0, PENDING_SHOW_MINIMUM_MS - shownFor),
      )
    },
    stop: stopTimer,
  }
}

/**
 * The pending look for `isPending`, the way spin-delay does it: it shows only when the work takes
 * longer than `PENDING_SHOW_DELAY_MS`, and then stays at least `PENDING_SHOW_MINIMUM_MS`. Quick
 * work shows no change at all.
 */
export function createDelayedPendingLook(isPending: Accessor<boolean>): Accessor<boolean> {
  const [showsPending, setShowsPending] = createSignal(false)
  const timing = pendingLookTiming(setShowsPending)
  createEffect(isPending, (pending) => (pending ? timing.workStarted() : timing.workEnded()))
  onCleanup(timing.stop)
  return showsPending
}
