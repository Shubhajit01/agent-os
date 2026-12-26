import type { BrowserPage } from "./connect-to-daemon.ts"

/** The real browser page: its address, its session storage and `fetch`. */
export const thisBrowserPage = (): BrowserPage => ({
  origin: window.location.origin,
  fragment: window.location.hash,
  sessionStorage: window.sessionStorage,
  clearFragment: () =>
    window.history.replaceState(null, "", window.location.pathname + window.location.search),
  goToPath: (path) => window.history.replaceState(null, "", path),
  reload: () => window.location.reload(),
  postJson: async (path, body) => {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    return { status: response.status, json: response.ok ? await response.json() : undefined }
  },
})
