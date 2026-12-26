import type { DaemonEvent } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createContext, createSignal, onSettled, useContext } from "solid-js"
import type { DaemonClient } from "./daemon-client.ts"

/**
 * How many times the daemon's state changed since the page connected. A screen that reads it in
 * an async memo loads again after each change. Events that come close together count once.
 * `SpendingChanged` is no such change: it comes all the time while an agent works.
 */
export type DaemonChangeCount = Accessor<number>

/** The change count, for every screen under the app layout. */
export const DaemonChangeCountContext = createContext<DaemonChangeCount>()

/** The change count. Only under the app layout, which provides it. */
export const useDaemonChangeCount = (): DaemonChangeCount => useContext(DaemonChangeCountContext)

/** One item each time a screen must load its state again. */
export const stateChangesIn = <E, R>(events: Stream.Stream<DaemonEvent, E, R>) =>
  events.pipe(
    Stream.filter((event) => event._tag !== "SpendingChanged"),
    Stream.debounce("150 millis"),
  )

/** Watches `daemon.watch` while the caller's owner lives, and counts the changes. */
export function createDaemonChangeCount(daemon: DaemonClient): DaemonChangeCount {
  const [changeCount, setChangeCount] = createSignal(0)
  onSettled(() => {
    const watching = Effect.runFork(
      stateChangesIn(daemon["daemon.watch"]()).pipe(
        Stream.runForEach(() => Effect.sync(() => setChangeCount((count) => count + 1))),
      ),
    )
    return () => {
      Effect.runFork(Fiber.interrupt(watching))
    }
  })
  return changeCount
}
