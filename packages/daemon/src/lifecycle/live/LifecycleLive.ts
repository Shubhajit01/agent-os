import { BunSocket } from "@effect/platform-bun"
import { Deferred, Effect, FileSystem, Layer, Random, Ref, Scope } from "effect"
import { Home } from "../../device/index.ts"
import type { GuiHandover } from "../../gui/index.ts"
import { DaemonAlreadyRunning, type DaemonRunEnding, Lifecycle } from "../Lifecycle.ts"

/** True when something accepts connections on the Unix socket (Effect socket from platform-bun). */
export const socketAnswers = (socketPath: string): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const socket = yield* BunSocket.makeNet({ path: socketPath, openTimeout: "1 second" })
    // Getting the reader waits until the connection is open, or fails.
    yield* socket.reader
    return true
  }).pipe(
    Effect.scoped,
    Effect.orElseSucceed(() => false),
  )

/**
 * True when a process with this pid exists. EPERM means it exists but is not ours.
 * Effect has no API to ask about a process it did not start, so this uses `process.kill(pid, 0)`.
 */
export const processAlive = (pid: number): boolean => {
  try {
    // biome-ignore lint/style/noRestrictedGlobals: Effect cannot probe a process it did not start
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** The pid in the pid file at `pidPath`, if the file holds one. */
const readPidFile = (pidPath: string) =>
  Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(pidPath)).pipe(
    Effect.map((text) => {
      const pid = Number.parseInt(text.trim(), 10)
      return Number.isInteger(pid) && pid > 0 ? pid : undefined
    }),
    Effect.orElseSucceed(() => undefined),
  )

/**
 * The pid in the pid file at `pidPath` when that process is alive: it holds the single-instance
 * lock. `undefined` when there is no pid file, or it is stale. One rule for `acquire` and for a
 * client that waits until the daemon has exited.
 */
export const livePidInPidFile = (pidPath: string) =>
  Effect.map(readPidFile(pidPath), (pid) =>
    pid !== undefined && processAlive(pid) ? pid : undefined,
  )

const SIGNALS = ["SIGINT", "SIGTERM"] as const

/**
 * Single instance per home, by the pid file and a live check on the Unix socket.
 * - A daemon that answers on the socket wins: `acquire` fails with `DaemonAlreadyRunning`.
 * - A pid file of a live process also wins (a daemon that starts now, or one in this process).
 * - Else the socket and pid file are stale: `acquire` removes them and writes its own pid file.
 *   The pid file is created by an atomic hard link, so two starts cannot both take the lock.
 * The Layer's scope removes the pid file and socket when it closes, if `acquire` took the lock.
 * SIGINT and SIGTERM complete `awaitEndOfRun`, as `requestShutdown` does.
 */
export const LifecycleLive = Layer.effect(
  Lifecycle,
  Effect.gen(function* () {
    const home = yield* Home
    const fs = yield* FileSystem.FileSystem
    const scope = yield* Effect.scope

    const readPid = readPidFile(home.pidPath).pipe(Effect.provideService(FileSystem.FileSystem, fs))

    const removeFile = (path: string): Effect.Effect<void> =>
      // biome-ignore lint/plugin/fs-write-via-guard: pid file and socket in home; runs after guard.ensureReady (PlatformLive)
      fs.remove(path, { force: true }).pipe(Effect.orDie)

    /**
     * Creates the pid file only when it does not exist. False when it exists.
     * The pid goes to a temp file first, then a hard link puts it at `pidPath`. The link is atomic
     * and fails when `pidPath` exists, so a reader never sees an empty pid file. (With a `wx`
     * write, open and write are two steps: a second start could read "", think the file is stale,
     * remove it and take the lock too.)
     */
    // biome-ignore-start lint/plugin/fs-write-via-guard: pid file in home; runs after guard.ensureReady (PlatformLive)
    // biome-ignore-start lint/style/noRestrictedGlobals: Effect has no API for this (own pid)
    const createPidFile: Effect.Effect<boolean> = Effect.gen(function* () {
      const tmp = `${home.pidPath}.${process.pid}.${yield* Random.nextIntBetween(0, 2 ** 31)}`
      yield* fs.writeFileString(tmp, `${process.pid}\n`, { flag: "wx", mode: 0o600 })
      return yield* fs.link(tmp, home.pidPath).pipe(
        Effect.as(true),
        Effect.catchTag("PlatformError", (e) =>
          e.reason._tag === "AlreadyExists" ? Effect.succeed(false) : Effect.fail(e),
        ),
        Effect.ensuring(removeFile(tmp)),
      )
    }).pipe(Effect.orDie)
    // biome-ignore-end lint/style/noRestrictedGlobals: end of pid file block
    // biome-ignore-end lint/plugin/fs-write-via-guard: end of pid file block

    const shutdown = yield* Deferred.make<DaemonRunEnding>()
    const held = yield* Ref.make(false)

    const requestShutdown = Deferred.succeed(shutdown, { _tag: "StopAsked" }).pipe(Effect.asVoid)
    const requestRestart = (handover: GuiHandover) =>
      Deferred.succeed(shutdown, { _tag: "RestartAsked", handover }).pipe(Effect.asVoid)

    // An OS signal handler is an edge: it starts the Effect, with the services of this Layer.
    // biome-ignore lint/plugin/no-effect-run: an OS signal handler is an edge; it must start the Effect
    const runFork = Effect.runForkWith(yield* Effect.context())
    const onSignal = () => runFork(requestShutdown)
    yield* Effect.sync(() => {
      // biome-ignore lint/style/noRestrictedGlobals: Effect has no OS signal API in a Layer
      for (const signal of SIGNALS) process.on(signal, onSignal)
    })
    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        // biome-ignore lint/style/noRestrictedGlobals: Effect has no OS signal API in a Layer
        for (const signal of SIGNALS) process.off(signal, onSignal)
      }),
    )

    const release = Effect.gen(function* () {
      // Remove the pid file only while it is still ours.
      // biome-ignore lint/style/noRestrictedGlobals: Effect has no API for this (own pid)
      if ((yield* readPid) === process.pid) yield* removeFile(home.pidPath)
      yield* removeFile(home.socketPath)
    })

    const refuse = Effect.fnUntraced(function* (pid: number | undefined) {
      return yield* new DaemonAlreadyRunning(
        pid === undefined ? { socketPath: home.socketPath } : { socketPath: home.socketPath, pid },
      )
    })

    const takeLock: Effect.Effect<void, DaemonAlreadyRunning> = Effect.gen(function* () {
      if (yield* socketAnswers(home.socketPath)) return yield* refuse(yield* readPid)
      for (let attempt = 0; attempt < 2; attempt++) {
        if (yield* createPidFile) {
          yield* removeFile(home.socketPath)
          return
        }
        const livePid = yield* livePidInPidFile(home.pidPath).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
        )
        if (livePid !== undefined) return yield* refuse(livePid)
        yield* removeFile(home.pidPath)
      }
      return yield* refuse(yield* readPid)
    })

    const acquire = Effect.uninterruptible(
      Effect.gen(function* () {
        if (yield* Ref.get(held)) return
        yield* takeLock
        yield* Ref.set(held, true)
        yield* Scope.addFinalizer(scope, release)
      }),
    )

    return Lifecycle.of({
      acquire,
      awaitEndOfRun: Deferred.await(shutdown),
      requestShutdown,
      requestRestart,
      startedAt: new Date(),
    })
  }),
)
