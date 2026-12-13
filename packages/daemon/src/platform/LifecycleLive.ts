import * as Fs from "node:fs/promises"
import * as Net from "node:net"
import { Deferred, Effect, Layer, Ref, Scope } from "effect"
import { Home } from "./Home.ts"
import { DaemonAlreadyRunning, Lifecycle } from "./Lifecycle.ts"

/** True when something accepts connections on the Unix socket. */
export const socketAnswers = (socketPath: string): Effect.Effect<boolean> =>
  Effect.callback<boolean>((resume) => {
    const socket = Net.createConnection({ path: socketPath })
    socket.once("connect", () => {
      socket.destroy()
      resume(Effect.succeed(true))
    })
    socket.once("error", () => resume(Effect.succeed(false)))
    return Effect.sync(() => socket.destroy())
  })

/** True when a process with this pid exists. EPERM means it exists but is not ours. */
export const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"
  }
}

const readPid = (pidPath: string): Effect.Effect<number | undefined> =>
  Effect.promise(() => Fs.readFile(pidPath, "utf8").catch(() => "")).pipe(
    Effect.map((text) => {
      const pid = Number.parseInt(text.trim(), 10)
      return Number.isInteger(pid) && pid > 0 ? pid : undefined
    }),
  )

const removeFile = (path: string): Effect.Effect<void> =>
  Effect.promise(() => Fs.rm(path, { force: true }))

/** Creates the pid file only when it does not exist. False when it exists. */
const createPidFile = (pidPath: string): Effect.Effect<boolean> =>
  Effect.promise(() =>
    Fs.writeFile(pidPath, `${process.pid}\n`, { flag: "wx", mode: 0o600 }).then(
      () => true,
      (e: NodeJS.ErrnoException) => {
        if (e.code === "EEXIST") return false
        throw e
      },
    ),
  )

const SIGNALS = ["SIGINT", "SIGTERM"] as const

/**
 * Single instance per home, by the pid file and a live check on the Unix socket.
 * - A daemon that answers on the socket wins: `acquire` fails with `DaemonAlreadyRunning`.
 * - A pid file of a live process also wins (a daemon that starts now, or one in this process).
 * - Else the socket and pid file are stale: `acquire` removes them and writes its own pid file.
 *   The pid file is created with `wx`, so two starts cannot both take the lock.
 * The Layer's scope removes the pid file and socket when it closes, if `acquire` took the lock.
 * SIGINT and SIGTERM complete `awaitShutdown`, as `requestShutdown` does.
 */
export const LifecycleLive = Layer.effect(
  Lifecycle,
  Effect.gen(function* () {
    const home = yield* Home
    const scope = yield* Effect.scope
    const shutdown = yield* Deferred.make<void>()
    const held = yield* Ref.make(false)

    const requestShutdown = Deferred.succeed(shutdown, undefined).pipe(Effect.asVoid)

    const onSignal = () => Effect.runFork(requestShutdown)
    yield* Effect.sync(() => {
      for (const signal of SIGNALS) process.on(signal, onSignal)
    })
    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        for (const signal of SIGNALS) process.off(signal, onSignal)
      }),
    )

    const release = Effect.gen(function* () {
      // Remove the pid file only while it is still ours.
      if ((yield* readPid(home.pidPath)) === process.pid) yield* removeFile(home.pidPath)
      yield* removeFile(home.socketPath)
    })

    const refuse = Effect.fnUntraced(function* (pid: number | undefined) {
      return yield* new DaemonAlreadyRunning(
        pid === undefined ? { socketPath: home.socketPath } : { socketPath: home.socketPath, pid },
      )
    })

    const takeLock: Effect.Effect<void, DaemonAlreadyRunning> = Effect.gen(function* () {
      if (yield* socketAnswers(home.socketPath)) return yield* refuse(yield* readPid(home.pidPath))
      for (let attempt = 0; attempt < 2; attempt++) {
        if (yield* createPidFile(home.pidPath)) {
          yield* removeFile(home.socketPath)
          return
        }
        const pid = yield* readPid(home.pidPath)
        if (pid !== undefined && processAlive(pid)) return yield* refuse(pid)
        yield* removeFile(home.pidPath)
      }
      return yield* refuse(yield* readPid(home.pidPath))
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
      awaitShutdown: Deferred.await(shutdown),
      requestShutdown,
      startedAt: new Date(),
    })
  }),
)
