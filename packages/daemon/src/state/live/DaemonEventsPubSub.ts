import type { DaemonEvent } from "@agent-os/domain"
import { Effect, Layer, PubSub, Stream } from "effect"
import { DaemonEvents } from "../DaemonEvents.ts"

/**
 * How many events a watcher that reads slowly can fall behind before it loses the oldest. A GUI
 * that loses events reloads; the daemon never waits for a tab.
 */
const EVENTS_KEPT_FOR_A_SLOW_WATCHER = 1024

/** `DaemonEvents` on a sliding `PubSub` in daemon memory. */
export const DaemonEventsPubSub = Layer.effect(
  DaemonEvents,
  Effect.gen(function* () {
    const pubsub = yield* Effect.acquireRelease(
      PubSub.sliding<DaemonEvent>(EVENTS_KEPT_FOR_A_SLOW_WATCHER),
      PubSub.shutdown,
    )
    return DaemonEvents.of({
      publish: (event) => PubSub.publish(pubsub, event).pipe(Effect.asVoid),
      subscribe: Stream.fromPubSub(pubsub),
    })
  }),
)
