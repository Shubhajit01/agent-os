import * as ChildProcess from "node:child_process"
import * as Fs from "node:fs/promises"
import { type Duration, Effect, Layer, Ref } from "effect"
import { DeviceGuard } from "../platform/DeviceGuard.ts"
import { Home } from "../platform/Home.ts"
import { socketAnswers } from "../platform/LifecycleLive.ts"
import { DaemonProcess, DaemonStartFailed } from "./DaemonProcess.ts"

export interface DaemonProcessOptions {
  /** The command that runs the daemon in the foreground, e.g. `["agent-os", "daemon", "run"]`. */
  readonly command: ReadonlyArray<string>
  /** Limit for the socket to answer. Default 10 seconds. */
  readonly startTimeout?: Duration.Input
}

/**
 * The command for `agent-os daemon run` from this same program.
 * A `bun build --compile` binary has its entry under `/$bunfs/`: then the binary is the program.
 * Else Bun runs a script: the program is `bun <script>`.
 */
export const selfCommand = (args: ReadonlyArray<string>): ReadonlyArray<string> => {
  const script = process.argv[1]
  const compiled = script === undefined || script.startsWith("/$bunfs/") || script.includes("~BUN")
  return compiled ? [process.execPath, ...args] : [process.execPath, script, ...args]
}

const LOG_TAIL_LINES = 20

const readLogTail = (logPath: string): Effect.Effect<string> =>
  Effect.promise(() =>
    Fs.readFile(logPath, "utf8").then(
      (text) => text.trimEnd().split("\n").slice(-LOG_TAIL_LINES).join("\n"),
      () => "",
    ),
  )

/**
 * Spawns the daemon with `node:child_process` (detached, own process group, stdin closed,
 * stdout and stderr appended to `<home>/daemon.log`) and `unref`s it, so the CLI can exit.
 * The child gets `AGENT_OS_HOME = home.root`, so it uses the same home as the CLI.
 */
export const makeDaemonProcessLive = (options: DaemonProcessOptions) =>
  Layer.effect(
    DaemonProcess,
    Effect.gen(function* () {
      const home = yield* Home
      const guard = yield* DeviceGuard
      const startTimeout = options.startTimeout ?? "10 seconds"
      const [file, ...args] = options.command
      if (file === undefined) return yield* Effect.die(new Error("DaemonProcess: empty command"))

      const failed = (reason: string, exitCode?: number) =>
        Effect.flatMap(
          readLogTail(home.logPath),
          (logTail) =>
            new DaemonStartFailed(
              exitCode === undefined ? { reason, logTail } : { reason, logTail, exitCode },
            ),
        )

      const readPid = Effect.promise(() =>
        Fs.readFile(home.pidPath, "utf8").then(
          (t) => Number.parseInt(t.trim(), 10),
          () => -1,
        ),
      )

      const spawn = Effect.gen(function* () {
        yield* guard.allowWrite(home.logPath).pipe(Effect.orDie)
        const log = yield* Effect.promise(() => Fs.open(home.logPath, "a", 0o600))
        return yield* Effect.try({
          try: () => {
            const child = ChildProcess.spawn(file, args, {
              detached: true,
              stdio: ["ignore", log.fd, log.fd],
              env: { ...process.env, AGENT_OS_HOME: home.root },
            })
            child.unref()
            return child
          },
          catch: (e) => e,
        }).pipe(
          Effect.ensuring(Effect.promise(() => log.close())),
          Effect.catch((e) => failed(`could not run ${file}: ${String(e)}`)),
        )
      })

      const start = Effect.gen(function* () {
        yield* guard.ensureReady
        if (yield* socketAnswers(home.socketPath)) {
          return { pid: yield* readPid, alreadyRunning: true }
        }
        const child = yield* spawn
        const exited = yield* Ref.make<number | null | undefined>(undefined)
        child.once("exit", (code) => Effect.runSync(Ref.set(exited, code)))

        const wait = Effect.gen(function* () {
          while (true) {
            if (yield* socketAnswers(home.socketPath)) return
            const code = yield* Ref.get(exited)
            if (code !== undefined) return yield* failed("the daemon exited at start", code ?? -1)
            yield* Effect.sleep("25 millis")
          }
        })
        yield* wait.pipe(
          Effect.timeoutOrElse({
            duration: startTimeout,
            orElse: () => failed("the daemon did not answer in time"),
          }),
        )
        return { pid: child.pid ?? (yield* readPid), alreadyRunning: false }
      })

      return DaemonProcess.of({ start })
    }),
  )
