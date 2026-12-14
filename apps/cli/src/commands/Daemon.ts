import { DaemonClient, DaemonProcess, runDaemon } from "@agent-os/daemon"
import { Console, Effect } from "effect"
import { Command } from "effect/cli"
import { withExplain } from "../output/Explain.ts"

// agent-os daemon start | stop | run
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

const run = Command.make("run", {}, () => runDaemon).pipe(
  Command.withDescription("Run the daemon in the foreground (start uses this)."),
)

export const daemon = Command.make("daemon").pipe(
  Command.withDescription("Start, stop or run the local daemon."),
  Command.withSubcommands([start, stop, run]),
)
