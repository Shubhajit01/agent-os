import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createContext, createSignal, onSettled, useContext } from "solid-js"
import type { DaemonClient } from "./daemon-client.ts"

/**
 * How many times the daemon's state changed since the page connected. A screen that reads it in
 * an async memo loads again after each change. Events that come close together count once.
 */
export type DaemonChangeCount = Accessor<number>

/** The change count, for every screen under the app layout. */
export const DaemonChangeCountContext = createContext<DaemonChangeCount>()

/** The change count. Only under the app layout, which provides it. */
export const useDaemonChangeCount = (): DaemonChangeCount => useContext(DaemonChangeCountContext)

/** Watches `daemon.watch` while the caller's owner lives, and counts the changes. */
export function createDaemonChangeCount(daemon: DaemonClient): DaemonChangeCount {
  const [changeCount, setChangeCount] = createSignal(0)
  onSettled(() => {
    const watching = Effect.runFork(
      daemon["daemon.watch"]().pipe(
        Stream.debounce("150 millis"),
        Stream.runForEach(() => Effect.sync(() => setChangeCount((count) => count + 1))),
      ),
    )
    return () => {
      Effect.runFork(Fiber.interrupt(watching))
    }
  })
  return changeCount
}
