import { type Duration, Effect, FileSystem, Layer } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { DeviceGuard, Home } from "../../device/index.ts"
import { DaemonProcess, DaemonStartFailed } from "../DaemonProcess.ts"
import { livePidInPidFile, socketAnswers } from "./LifecycleLive.ts"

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
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no API for this (own script path)
  const script = process.argv[1]
  const compiled = script === undefined || script.startsWith("/$bunfs/") || script.includes("~BUN")
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no API for this (own executable path)
  return compiled ? [process.execPath, ...args] : [process.execPath, script, ...args]
}

const LOG_TAIL_LINES = 20

/**
 * The one gap in Effect's platform API: a child's stdout can be a file descriptor, but
 * `FileSystem.File` does not expose its descriptor in its type. The Bun and Node File
 * implementations keep it in `fd`; this reads it, and fails loudly if it is ever missing.
 */
const fileDescriptor = (file: FileSystem.File): Effect.Effect<number> => {
  const fd = (file as unknown as { readonly fd?: unknown }).fd
  return typeof fd === "number"
    ? Effect.succeed(fd)
    : Effect.die(new Error("FileSystem.File has no fd: cannot send daemon output to the log"))
}

/**
 * Spawns the daemon with Effect's `ChildProcessSpawner` (Bun implementation from
 * `@effect/platform-bun`): detached (own process group), stdin ignored, stdout and stderr
 * appended to `<home>/daemon.log`. The handle is `unref`ed: the daemon no longer belongs to
 * the CLI's scope, so it outlives the CLI. The child gets `AGENT_OS_HOME = home.root`.
 * Needs Home, DeviceGuard, FileSystem and ChildProcessSpawner (all in `BunServices`).
 */
export const makeDaemonProcessLive = (options: DaemonProcessOptions) =>
  Layer.effect(
    DaemonProcess,
    Effect.gen(function* () {
      const home = yield* Home
      const guard = yield* DeviceGuard
      const fs = yield* FileSystem.FileSystem
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const startTimeout = options.startTimeout ?? "10 seconds"
      const [file, ...args] = options.command
      if (file === undefined) return yield* Effect.die(new Error("DaemonProcess: empty command"))

      const readLogTail = fs.readFileString(home.logPath).pipe(
        Effect.map((text) => text.trimEnd().split("\n").slice(-LOG_TAIL_LINES).join("\n")),
        Effect.orElseSucceed(() => ""),
      )

      const failed = (reason: string, exitCode?: number) =>
        Effect.flatMap(
          readLogTail,
          (logTail) =>
            new DaemonStartFailed(
              exitCode === undefined ? { reason, logTail } : { reason, logTail, exitCode },
            ),
        )

      const readPid = fs.readFileString(home.pidPath).pipe(
        Effect.map((t) => Number.parseInt(t.trim(), 10)),
        Effect.orElseSucceed(() => -1),
      )

      const spawnDaemon = Effect.gen(function* () {
        yield* guard.allowWrite(home.logPath).pipe(Effect.orDie)
        // The log is open only while we spawn; the child keeps its own copy of the descriptor.
        const handle = yield* Effect.scoped(
          Effect.gen(function* () {
            // biome-ignore lint/plugin/fs-write-via-guard: opens daemon.log after guard.allowWrite above
            const log = yield* fs.open(home.logPath, { flag: "a", mode: 0o600 })
            const fd = yield* fileDescriptor(log)
            const command = ChildProcess.make(file, args, {
              detached: true,
              stdin: "ignore",
              stdout: fd,
              stderr: fd,
              env: { AGENT_OS_HOME: home.root },
              extendEnv: true,
            })
            const handle = yield* spawner.spawn(command)
            // Before the scope closes: an unref'ed child is not stopped by the scope.
            // The daemon is never re-ref'ed, so the re-ref effect is dropped on purpose.
            yield* Effect.asVoid(handle.unref)
            return handle
          }),
        ).pipe(Effect.catch((e) => failed(`could not run ${file}: ${e.message}`)))
        return handle
      })

      const livePidOfOtherStart = livePidInPidFile(home.pidPath).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
      )

      /** The daemon that answers now: ours, or one that another command started first. */
      const answeringDaemon = (ourPid: number) =>
        Effect.map(readPid, (pid) => ({ pid, alreadyRunning: pid !== ourPid }))

      const waitForOtherStart = (ourPid: number) =>
        Effect.gen(function* () {
          while (!(yield* socketAnswers(home.socketPath))) {
            if ((yield* livePidOfOtherStart) === undefined) {
              return yield* failed("the daemon that another command started exited")
            }
            yield* Effect.sleep("25 millis")
          }
          return yield* answeringDaemon(ourPid)
        })

      const start = Effect.gen(function* () {
        yield* guard.ensureReady
        if (yield* socketAnswers(home.socketPath)) {
          return { pid: yield* readPid, alreadyRunning: true }
        }
        const handle = yield* spawnDaemon

        /**
         * Waits until a daemon answers. Ours can exit because another start took the lock first
         * (two commands restart at once): then the other daemon answers, and nothing failed.
         */
        const wait = Effect.gen(function* () {
          while (true) {
            if (yield* socketAnswers(home.socketPath)) return yield* answeringDaemon(handle.pid)
            if (!(yield* handle.isRunning.pipe(Effect.orElseSucceed(() => true)))) {
              if ((yield* livePidOfOtherStart) !== undefined) {
                return yield* waitForOtherStart(handle.pid)
              }
              const code = yield* handle.exitCode.pipe(Effect.orElseSucceed(() => -1))
              return yield* failed("the daemon exited at start", code)
            }
            yield* Effect.sleep("25 millis")
          }
        })
        const started = yield* wait.pipe(
          Effect.timeoutOrElse({
            duration: startTimeout,
            // Do not leave a daemon that never answered running in the background.
            orElse: () =>
              Effect.ignore(handle.kill()).pipe(
                Effect.andThen(failed("the daemon did not answer in time")),
              ),
          }),
        )
        return started
      })

      return DaemonProcess.of({ start })
    }),
  )
