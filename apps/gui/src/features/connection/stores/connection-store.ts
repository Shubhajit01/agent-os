import { Effect, Exit, Scope } from "effect"
import { type Accessor, createSignal, onSettled } from "solid-js"
import {
  type BrowserPage,
  type ConnectionState,
  connectToDaemon,
} from "../api/connect-to-daemon.ts"

/**
 * Connects the page to the daemon once it is on screen, and closes the connection when the owner
 * goes. Only `connectToDaemon` writes the state; components read it.
 */
export function createConnectionStore(page: BrowserPage): {
  readonly connectionState: Accessor<ConnectionState>
} {
  const [connectionState, setConnectionState] = createSignal<ConnectionState>({
    _tag: "Connecting",
  })
  onSettled(() => {
    const scope = Effect.runSync(Scope.make())
    Effect.runFork(connectToDaemon(page, setConnectionState, scope))
    return () => {
      Effect.runFork(Scope.close(scope, Exit.void))
    }
  })
  return { connectionState }
}
