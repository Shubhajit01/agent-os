import { DaemonClient, DaemonProcess, runDaemon, VERSION } from "@agent-os/daemon"
import { Console, Effect } from "effect"
import { Command, Flag } from "effect/cli"
import { withExplain } from "../output/Explain.ts"

/** Stops the daemon if it runs (its attempts give their tasks back), then starts it again. */
const restartDaemon = Effect.gen(function* () {
  const client = yield* DaemonClient
  if (yield* client.isRunning) yield* client.shutdown
  return yield* (yield* DaemonProcess).start
})

/** True when a daemon answers and runs another agent-os version. */
const daemonRunsOtherVersion = Effect.gen(function* () {
  const client = yield* DaemonClient
  if (!(yield* client.isRunning)) return false
  return (yield* client.status).version !== VERSION
})

/**
 * Restarts a daemon that runs another agent-os version, so that the CLI and the daemon have the
 * same RPCs. After the user puts in a new binary, the old daemon would keep running otherwise.
 * Two commands can do this at the same time: `shutdown` waits for a daemon that the other command
 * already stops, and `start` reports a daemon that the other command started first.
 */
export const restartDaemonOfOtherVersion = withExplain(
  Effect.gen(function* () {
    if (!(yield* daemonRunsOtherVersion)) return
    yield* Console.log(`The daemon runs another agent-os version. Restarting it as ${VERSION}.`)
    yield* (yield* DaemonClient).shutdown
    const started = yield* (yield* DaemonProcess).start
    yield* Console.log(
      started.alreadyRunning
        ? `Another command restarted the daemon (pid ${started.pid}).`
        : `The daemon started again (pid ${started.pid}).`,
    )
  }),
)

// agent-os daemon start | stop | restart | run
const start = Command.make("start", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const started = yield* (yield* DaemonProcess).start
      yield* Console.log(
        started.alreadyRunning
          ? `The daemon is already running (pid ${started.pid}).`
          : `The daemon started (pid ${started.pid}).`,
      )
    }),
  ),
).pipe(Command.withDescription("Start the daemon in the background."))

const stop = Command.make("stop", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const client = yield* DaemonClient
      if (!(yield* client.isRunning)) return yield* Console.log("The daemon is not running.")
      yield* client.shutdown
      yield* Console.log("The daemon stopped.")
    }),
  ),
).pipe(Command.withDescription("Stop the daemon."))

const restart = Command.make("restart", {}, () =>
  withExplain(
    Effect.gen(function* () {
      const restarted = yield* restartDaemon
      yield* Console.log(`The daemon started again (pid ${restarted.pid}).`)
    }),
  ),
).pipe(Command.withDescription("Stop the daemon, then start it (after a new agent-os binary)."))

const setup = Flag.Boolean("setup").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "With no home folder yet: wait for setup from the GUI (agent-os open uses this).",
  ),
)

const run = Command.make("run", { setup }, ({ setup }) => runDaemon({ setup })).pipe(
  Command.withDescription("Run the daemon in the foreground (start uses this)."),
)

export const daemon = Command.make("daemon").pipe(
  Command.withDescription("Start, stop, restart or run the local daemon."),
  Command.withSubcommands([start, stop, restart, run]),
)
