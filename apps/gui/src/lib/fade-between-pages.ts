import { useBeforeLeave, useLocation } from "@solidjs/router"
import { until } from "solid-js"
import { opensAnotherPage } from "./screen-paths.ts"

/** The screen stands still until the next page is open, so a page that does not open must not hold it. */
const LONGEST_STANDSTILL_IN_MS = 100

/** On Back and Forward the router gives a number of steps; the browser is at the new address already. */
const pathOfNextPage = (destination: string | number) =>
  typeof destination === "number"
    ? window.location.pathname
    : new URL(destination, window.location.origin).pathname

/**
 * Fades from the old page to the next one with a view transition of the browser; the CSS is in
 * `app.css`. The router has no view transitions, so this holds the page change until the browser has
 * its picture of the old page. The fade does not wait for the next page's data: that content shows
 * when it arrives, also during the fade.
 */
export function createFadeBetweenPages() {
  const location = useLocation()

  const nextPageToOpen = (oldPath: string) =>
    until(() => location.pathname !== oldPath, { timeout: LONGEST_STANDSTILL_IN_MS }).catch(
      () => undefined,
    )

  useBeforeLeave((leaving) => {
    if (document.startViewTransition === undefined || leaving.defaultPrevented) return
    if (!opensAnotherPage(leaving.from.pathname, pathOfNextPage(leaving.to))) return
    leaving.preventDefault()
    document.startViewTransition(async () => {
      const oldPath = location.pathname
      leaving.retry(true)
      await nextPageToOpen(oldPath)
    })
  })
}
