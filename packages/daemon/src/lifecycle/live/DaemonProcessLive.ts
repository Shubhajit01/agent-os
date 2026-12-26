import { type Duration, Effect, FileSystem, Layer, Path, type Scope } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { DeviceGuard, Home, makeHome, SetupDaemonFolder } from "../../device/index.ts"
import { type GuiHandover, guiHandoverEnvironment } from "../../gui/index.ts"
import { DaemonProcess, DaemonStartFailed } from "../DaemonProcess.ts"
import { livePidInPidFile, socketAnswers } from "./LifecycleLive.ts"

export interface DaemonProcessOptions {
  /**
   * The command that runs the daemon in the foreground, e.g. `["agent-os", "daemon", "run"]`.
   * `startSetupDaemon` adds `--setup`.
   */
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

/** Where one daemon keeps its socket, pid lock and log. */
interface DaemonFiles {
  readonly socketPath: string
  readonly pidPath: string
  readonly logPath: string
}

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
 * appended to `daemon.log` (in the home folder, or in the setup daemon's folder). The handle is
 * `unref`ed: the daemon no longer belongs to the CLI's scope, so it outlives the CLI. The child
 * gets `AGENT_OS_HOME = home.root`, and `TMPDIR` of the setup daemon folder. Needs Home, DeviceGuard, SetupDaemonFolder, FileSystem and
 * ChildProcessSpawner (all but SetupDaemonFolder in `BunServices`).
 */
export const makeDaemonProcessLive = (options: DaemonProcessOptions) =>
  Layer.effect(
    DaemonProcess,
    Effect.gen(function* () {
      const home = yield* Home
      const guard = yield* DeviceGuard
      const setupDaemonFolder = yield* SetupDaemonFolder
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const startTimeout = options.startTimeout ?? "10 seconds"
      const [file, ...fullDaemonArgs] = options.command
      if (file === undefined) return yield* Effect.die(new Error("DaemonProcess: empty command"))

      const setupDaemonFiles: DaemonFiles = yield* makeHome(setupDaemonFolder.path)

      /**
       * Starts the daemon of `files` with `args`, unless one answers there already, and waits until
       * one answers. `openLog` opens `files.logPath` for appending, through the module that may
       * write there. `environment` adds to the child's environment.
       */
      const startAndWaitForSocket = (
        files: DaemonFiles,
        args: ReadonlyArray<string>,
        openLog: Effect.Effect<FileSystem.File, unknown, Scope.Scope>,
        environment: Record<string, string> = {},
      ) =>
        Effect.gen(function* () {
          const readLogTail = fs.readFileString(files.logPath).pipe(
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

          const readPid = fs.readFileString(files.pidPath).pipe(
            Effect.map((t) => Number.parseInt(t.trim(), 10)),
            Effect.orElseSucceed(() => -1),
          )

          const spawnDaemon = Effect.scoped(
            Effect.gen(function* () {
              // The log is open only while we spawn; the child keeps its own copy of the descriptor.
              const fd = yield* fileDescriptor(yield* openLog.pipe(Effect.orDie))
              const command = ChildProcess.make(file, args, {
                detached: true,
                stdin: "ignore",
                stdout: fd,
                stderr: fd,
                env: {
                  AGENT_OS_HOME: home.root,
                  // The child must find the same setup daemon folder as this process.
                  TMPDIR: path.dirname(setupDaemonFolder.path),
                  ...environment,
                },
                extendEnv: true,
              })
              const handle = yield* spawner.spawn(command)
              // Before the scope closes: an unref'ed child is not stopped by the scope.
              // The daemon is never re-ref'ed, so the re-ref effect is dropped on purpose.
              yield* Effect.asVoid(handle.unref)
              return handle
            }),
          ).pipe(Effect.catch((e) => failed(`could not run ${file}: ${e.message}`)))

          const livePidOfOtherStart = livePidInPidFile(files.pidPath).pipe(
            Effect.provideService(FileSystem.FileSystem, fs),
          )

          /** The daemon that answers now: ours, or one that another command started first. */
          const answeringDaemon = (ourPid: number) =>
            Effect.map(readPid, (pid) => ({ pid, alreadyRunning: pid !== ourPid }))

          const waitForOtherStart = (ourPid: number) =>
            Effect.gen(function* () {
              while (!(yield* socketAnswers(files.socketPath))) {
                if ((yield* livePidOfOtherStart) === undefined) {
                  return yield* failed("the daemon that another command started exited")
                }
                yield* Effect.sleep("25 millis")
              }
              return yield* answeringDaemon(ourPid)
            })

          if (yield* socketAnswers(files.socketPath)) {
            return { pid: yield* readPid, alreadyRunning: true }
          }
          const handle = yield* spawnDaemon

          /**
           * Waits until a daemon answers. Ours can exit because another start took the lock first
           * (two commands restart at once): then the other daemon answers, and nothing failed.
           */
          const wait = Effect.gen(function* () {
            while (true) {
              if (yield* socketAnswers(files.socketPath)) return yield* answeringDaemon(handle.pid)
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
          return yield* wait.pipe(
            Effect.timeoutOrElse({
              duration: startTimeout,
              // Do not leave a daemon that never answered running in the background.
              orElse: () =>
                Effect.ignore(handle.kill()).pipe(
                  Effect.andThen(failed("the daemon did not answer in time")),
                ),
            }),
          )
        })

      const openHomeLog = Effect.gen(function* () {
        yield* guard.allowWrite(home.logPath)
        // biome-ignore lint/plugin/fs-write-via-guard: opens daemon.log after guard.allowWrite above
        return yield* fs.open(home.logPath, { flag: "a", mode: 0o600 })
      })

      const openSetupDaemonLog =
        // biome-ignore lint/plugin/fs-write-via-guard: the setup daemon's own private folder (D7), prepared by SetupDaemonFolder just before
        fs.open(setupDaemonFiles.logPath, { flag: "a", mode: 0o600 })

      return DaemonProcess.of({
        start: Effect.gen(function* () {
          yield* guard.ensureReady
          return yield* startAndWaitForSocket(home, fullDaemonArgs, openHomeLog)
        }),
        startWithGuiHandover: (handover: GuiHandover) =>
          Effect.gen(function* () {
            yield* guard.ensureReady
            return yield* startAndWaitForSocket(
              home,
              fullDaemonArgs,
              openHomeLog,
              guiHandoverEnvironment(handover),
            )
          }),
        startSetupDaemon: Effect.gen(function* () {
          yield* setupDaemonFolder.prepare
          return yield* startAndWaitForSocket(
            setupDaemonFiles,
            [...fullDaemonArgs, "--setup"],
            openSetupDaemonLog,
          )
        }),
      })
    }),
  )
