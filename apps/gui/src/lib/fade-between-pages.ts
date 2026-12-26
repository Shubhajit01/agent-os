import { browserHistory, type RouterHistory, useBeforeLeave } from "@solidjs/router"
import { flush } from "solid-js"
import { opensAnotherPage } from "./screen-paths.ts"

/**
 * Fades from the open page to the next one with a view transition of the browser; the CSS is in
 * `app.css`. The router has no view transitions, so the next page opens only when the browser has
 * its picture of the old one. The fade does not wait for the next page's data: that content shows
 * when it arrives, also during the fade.
 */
const fadeToNextPage = (openNextPage: () => void) => {
  const fade = document.startViewTransition(() => {
    openNextPage()
    flush()
  })
  // A newer page change ends this fade. The browser reports that as an error, but it is fine.
  fade.ready.catch(() => undefined)
}

const canFadeBetween = (openPath: string, nextPath: string) =>
  document.startViewTransition !== undefined && opensAnotherPage(openPath, nextPath)

/** Fades to the page of a pressed link. `browserHistoryWithPageFades` does the same for Back and Forward. */
export function createPageFadesOfLinks() {
  useBeforeLeave((leaving) => {
    if (typeof leaving.to === "number" || leaving.defaultPrevented) return
    const nextPath = new URL(leaving.to, window.location.origin).pathname
    if (!canFadeBetween(leaving.from.pathname, nextPath)) return
    leaving.preventDefault()
    fadeToNextPage(() => leaving.retry(true))
  })
}

/**
 * The browser's history for the router, with a fade on Back and Forward. `useBeforeLeave` cannot do
 * this one: it holds Back with a step forward, and the browser can lose one of two steps that come
 * close together.
 */
export function browserHistoryWithPageFades(): RouterHistory {
  const history = browserHistory()
  let openPath = window.location.pathname
  return {
    ...history,
    set: (nextLocation) => {
      history.set(nextLocation)
      openPath = window.location.pathname
    },
    init: (tellRouter) =>
      history.init?.(() => {
        const openPageOfAddress = () => {
          openPath = window.location.pathname
          tellRouter()
        }
        if (canFadeBetween(openPath, window.location.pathname)) fadeToNextPage(openPageOfAddress)
        else openPageOfAddress()
      }) ?? (() => undefined),
  }
}
