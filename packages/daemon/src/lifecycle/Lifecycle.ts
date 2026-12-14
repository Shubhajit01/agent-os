import { Context, type Effect, Schema } from "effect"

export class DaemonAlreadyRunning extends Schema.TaggedError<DaemonAlreadyRunning>()(
  "DaemonAlreadyRunning",
  { socketPath: Schema.String, pid: Schema.optionalKey(Schema.Number) },
) {}

/**
 * Process lifecycle of the daemon. Journey steps 2 and 11.
 * One daemon per home: refuses when a live daemon answers, cleans what a crash left behind.
 */
export class Lifecycle extends Context.Service<
  Lifecycle,
  {
    /** Takes the single-instance lock for the life of the scope. */
    readonly acquire: Effect.Effect<void, DaemonAlreadyRunning>
    /** Completes when a shutdown is asked (RPC or signal). */
    readonly awaitShutdown: Effect.Effect<void>
    readonly requestShutdown: Effect.Effect<void>
    readonly startedAt: Date
  }
>()("@agent-os/daemon/platform/Lifecycle") {}
