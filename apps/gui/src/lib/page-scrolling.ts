import { useLocation } from "@solidjs/router"
import { createEffect } from "solid-js"

/**
 * The page area scrolls on its own, beside the sidebar that stays in place. Each new page starts
 * at its top, as a browser does for a whole page.
 */
export function createPageScrollingToTopOnNewPage() {
  const location = useLocation()
  let pageArea: HTMLElement | undefined
  createEffect(
    () => location.pathname,
    () => {
      pageArea?.scrollTo({ top: 0 })
    },
  )
  return {
    setPageArea: (element: HTMLElement) => {
      pageArea = element
    },
  }
}
