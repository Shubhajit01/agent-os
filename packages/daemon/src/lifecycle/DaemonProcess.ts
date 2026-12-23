import { Context, type Effect, Schema } from "effect"
import type { GuardError, HomeNotOurs, HomeNotSetUp } from "../device/index.ts"

/** The daemon process did not answer on the socket in time, or it exited first. */
export class DaemonStartFailed extends Schema.TaggedError<DaemonStartFailed>()(
  "DaemonStartFailed",
  {
    reason: Schema.String,
    /** The last lines of `<home>/daemon.log`, to show the user. */
    logTail: Schema.String,
    exitCode: Schema.optionalKey(Schema.Int),
  },
) {}

export interface DaemonStarted {
  readonly pid: number
  /**
   * True when another daemon answers: one that ran already, or one that another command started
   * at the same time (ours then exits, because that one took the lock).
   */
  readonly alreadyRunning: boolean
}

/**
 * Starts the daemon in the background for `agent-os daemon start`. Journey step 2.
 * The daemon runs as its own process, detached from the terminal, with its output in
 * `<home>/daemon.log`. Stop goes through `DaemonClient.shutdown`.
 */
export class DaemonProcess extends Context.Service<
  DaemonProcess,
  {
    /** Checks the device guard, starts the daemon, and waits until the socket answers. */
    readonly start: Effect.Effect<
      DaemonStarted,
      DaemonStartFailed | HomeNotSetUp | HomeNotOurs | GuardError
    >
  }
>()("@agent-os/daemon/api/DaemonProcess") {}
