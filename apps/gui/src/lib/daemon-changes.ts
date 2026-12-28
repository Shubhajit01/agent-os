import type { DaemonEvent } from "@agent-os/domain"
import { Effect, Fiber, Stream } from "effect"
import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  onSettled,
  useContext,
} from "solid-js"
import { type DaemonClient, useDaemonClient } from "./daemon-client.ts"
import type { KeptAnswers } from "./kept-answers.ts"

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

/** The events that only the Run button listens to: it watches them on its own. */
export const isOnlyForTheRunButton = (event: DaemonEvent): boolean =>
  event._tag === "AppRunChanged" || event._tag === "MergedCodeInFolder"

/** `SpendingChanged` comes all the time while an agent works. */
export const changesTheState = (event: DaemonEvent): boolean =>
  event._tag !== "SpendingChanged" && !isOnlyForTheRunButton(event)

/** One item for all the events that come close together. */
const changesIn = <E, R>(events: Stream.Stream<DaemonEvent, E, R>) =>
  Stream.debounce(events, "150 millis")

/** One item each time a screen must load its state again. */
export const stateChangesIn = <E, R>(events: Stream.Stream<DaemonEvent, E, R>) =>
  changesIn(Stream.filter(events, changesTheState))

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

/**
 * The change count of the app. Each event first makes the kept reads of its project old, so that a
 * screen that loads again asks the daemon only about that project. Then the tabs that are kept
 * ready are asked again.
 */
export function createDaemonChangeCount(
  daemon: DaemonClient,
  keptAnswers: KeptAnswers,
): DaemonChangeCount {
  const events = daemon["daemon.watch"]().pipe(
    Stream.tap((event) => Effect.sync(() => keptAnswers.forgetWhatTheEventChanged(event))),
  )
  const changeCount = createCountOf(stateChangesIn(events))
  createEffect(changeCount, (count) => {
    if (count > 0) keptAnswers.askAgainAfterEvents()
  })
  return changeCount
}

/** Also counts `SpendingChanged`: only for a part that shows what the agents cost. */
export const createSpendingChangeCount = (): DaemonChangeCount =>
  createCountOf(
    changesIn(
      Stream.filter(useDaemonClient()["daemon.watch"](), (event) => !isOnlyForTheRunButton(event)),
    ),
  )
