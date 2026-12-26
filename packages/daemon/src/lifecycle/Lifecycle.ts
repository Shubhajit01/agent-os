import { Context, type Effect, Schema } from "effect"
import type { GuiHandover } from "../gui/index.ts"

export class DaemonAlreadyRunning extends Schema.TaggedError<DaemonAlreadyRunning>()(
  "DaemonAlreadyRunning",
  { socketPath: Schema.String, pid: Schema.optionalKey(Schema.Int) },
) {}

/**
 * What ends one run of the daemon: a stop, or a restart in a new process
 * (`daemon.restartInNewProcess`), with what the new process needs for the GUI tab.
 */
export type DaemonRunEnding =
  { readonly _tag: "StopAsked" } | { readonly _tag: "RestartAsked"; readonly handover: GuiHandover }

/**
 * Process lifecycle of the daemon. Journey steps 2 and 11.
 * One daemon per home: refuses when a live daemon answers, cleans what a crash left behind.
 */
export class Lifecycle extends Context.Service<
  Lifecycle,
  {
    /** Takes the single-instance lock for the life of the scope. */
    readonly acquire: Effect.Effect<void, DaemonAlreadyRunning>
    /** Completes when a stop (RPC or signal) or a restart is asked, with which one. */
    readonly awaitEndOfRun: Effect.Effect<DaemonRunEnding>
    readonly requestShutdown: Effect.Effect<void>
    /** Ends this run as a stop does; then the process starts a new daemon process and exits. */
    readonly requestRestart: (handover: GuiHandover) => Effect.Effect<void>
    readonly startedAt: Date
  }
>()("@agent-os/daemon/platform/Lifecycle") {}
