import { onCleanup } from "solid-js"

/** How close to the end of a list (in pixels) the next page starts to load. */
const NEAR_END_MARGIN_PX = 240

/**
 * Calls `onNearEnd` when the end of a scrolled list comes near: give the list to `setList` and
 * an element at its end to `setEnd`.
 */
export function createNearListEnd(onNearEnd: () => void) {
  let list: HTMLElement | undefined
  let end: HTMLElement | undefined
  let observer: IntersectionObserver | undefined
  const watch = () => {
    observer?.disconnect()
    if (list === undefined || end === undefined) return
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onNearEnd()
      },
      { root: list, rootMargin: `0px 0px ${NEAR_END_MARGIN_PX}px 0px` },
    )
    observer.observe(end)
  }
  onCleanup(() => observer?.disconnect())
  return {
    setList: (element: HTMLElement) => {
      list = element
      watch()
    },
    setEnd: (element: HTMLElement) => {
      end = element
      watch()
    },
  }
}
