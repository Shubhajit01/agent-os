import { Effect, Exit, Scope } from "effect"
import { createSignal, Match, onSettled, Switch } from "solid-js"
import {
  type BrowserPage,
  type ConnectionState,
  connectToDaemon,
} from "./connection/DaemonConnection.ts"
import { Router } from "./router.ts"
import { Sidebar } from "./shell/Sidebar.tsx"
import { SignInNeededPage } from "./shell/SignInNeededPage.tsx"

const thisBrowserPage: BrowserPage = {
  origin: window.location.origin,
  fragment: window.location.hash,
  sessionStorage: window.sessionStorage,
  clearFragment: () =>
    window.history.replaceState(null, "", window.location.pathname + window.location.search),
  postJson: async (path, body) => {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    return { status: response.status, json: response.ok ? await response.json() : undefined }
  },
}

export function App() {
  const [connection, setConnection] = createSignal<ConnectionState>({ _tag: "Connecting" })
  onSettled(() => {
    const scope = Effect.runSync(Scope.make())
    Effect.runFork(connectToDaemon(thisBrowserPage, setConnection, scope))
    return () => {
      Effect.runFork(Scope.close(scope, Exit.void))
    }
  })
  const connected = () => {
    const state = connection()
    return state._tag === "Connected" ? state : undefined
  }
  return (
    <Switch fallback={<main class="page page-centered" aria-busy="true" />}>
      <Match when={connected()}>
        {(state) => (
          <Router>
            {(page) => (
              <div class="app">
                <Sidebar daemon={state().daemon} />
                {page.children}
              </div>
            )}
          </Router>
        )}
      </Match>
      <Match when={connection()._tag === "SignInNeeded"}>
        <SignInNeededPage connectionLost={false} />
      </Match>
      <Match when={connection()._tag === "ConnectionLost"}>
        <SignInNeededPage connectionLost={true} />
      </Match>
    </Switch>
  )
}
