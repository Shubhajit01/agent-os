import type { DaemonEvent } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import { type Accessor, createContext, createSignal, onSettled, useContext } from "solid-js"
import { type DaemonClient, useDaemonClient } from "./daemon-client.ts"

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

/** One item for all the events that come close together. */
const changesIn = <E, R>(events: Stream.Stream<DaemonEvent, E, R>) =>
  Stream.debounce(events, "150 millis")

/** One item each time a screen must load its state again. */
export const stateChangesIn = <E, R>(events: Stream.Stream<DaemonEvent, E, R>) =>
  changesIn(Stream.filter(events, (event) => event._tag !== "SpendingChanged"))

/** Watches `changes` while the caller's owner lives, and counts them. */
function createCountOf<E>(changes: Stream.Stream<DaemonEvent, E>): DaemonChangeCount {
  const [changeCount, setChangeCount] = createSignal(0)
  onSettled(() => {
    const watching = Effect.runFork(
      Stream.runForEach(changes, () => Effect.sync(() => setChangeCount((count) => count + 1))),
    )
    return () => {
      Effect.runFork(Fiber.interrupt(watching))
    }
  })
  return changeCount
}

export const createDaemonChangeCount = (daemon: DaemonClient): DaemonChangeCount =>
  createCountOf(stateChangesIn(daemon["daemon.watch"]()))

/** Also counts `SpendingChanged`: only for a part that shows what the agents cost. */
export const createSpendingChangeCount = (): DaemonChangeCount =>
  createCountOf(changesIn(useDaemonClient()["daemon.watch"]()))
