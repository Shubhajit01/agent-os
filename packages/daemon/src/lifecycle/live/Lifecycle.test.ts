import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import * as Net from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Context, Effect, Exit, Fiber, Layer, Redacted, Scope } from "effect"
import { Home, Lifecycle, LifecycleLive } from "../../index.ts"

let root: string
let home: Home["Service"]

beforeEach(() => {
  // Short path: Unix socket paths have a small length limit.
  root = mkdtempSync(join(tmpdir(), "aos-"))
  home = {
    root,
    socketPath: join(root, "daemon.sock"),
    pidPath: join(root, "daemon.pid"),
    logPath: join(root, "daemon.log"),
  }
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const layer = () =>
  LifecycleLive.pipe(Layer.provide([Layer.succeed(Home, home), BunServices.layer]))

/** Builds the Layer in a new scope. The caller closes the scope. */
const build = Effect.gen(function* () {
  const scope = yield* Scope.make()
  const context = yield* Layer.buildWithScope(layer(), scope)
  return { scope, lifecycle: Context.get(context, Lifecycle) }
})

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect)

const listen = (path: string) =>
  new Promise<Net.Server>((resolve) => {
    const server = Net.createServer((socket) => socket.destroy())
    server.listen(path, () => resolve(server))
  })

const close = (server: Net.Server) => new Promise<void>((resolve) => server.close(() => resolve()))

const deadPid = async () => {
  const child = Bun.spawn(["true"])
  await child.exited
  return child.pid
}

describe("LifecycleLive", () => {
  test("acquire writes the pid file and the scope removes pid file and socket", async () => {
    await run(
      Effect.gen(function* () {
        const { scope, lifecycle } = yield* build
        yield* lifecycle.acquire
        expect(readFileSync(home.pidPath, "utf8").trim()).toBe(String(process.pid))
        writeFileSync(home.socketPath, "") // the RPC server would bind here
        yield* Scope.close(scope, Exit.void)
        expect(existsSync(home.pidPath)).toBe(false)
        expect(existsSync(home.socketPath)).toBe(false)
      }),
    )
  })

  test("acquire twice in one Layer is a no-op", async () => {
    await run(
      Effect.gen(function* () {
        const { scope, lifecycle } = yield* build
        yield* lifecycle.acquire
        yield* lifecycle.acquire
        yield* Scope.close(scope, Exit.void)
        expect(existsSync(home.pidPath)).toBe(false)
      }),
    )
  })

  test("without acquire the scope does not touch the files", async () => {
    writeFileSync(home.pidPath, "1\n")
    await run(
      Effect.gen(function* () {
        const { scope } = yield* build
        yield* Scope.close(scope, Exit.void)
      }),
    )
    expect(existsSync(home.pidPath)).toBe(true)
  })

  test("a stale socket and a pid file of a dead process are removed", async () => {
    writeFileSync(home.socketPath, "")
    writeFileSync(home.pidPath, `${await deadPid()}\n`)
    await run(
      Effect.gen(function* () {
        const { scope, lifecycle } = yield* build
        yield* lifecycle.acquire
        expect(existsSync(home.socketPath)).toBe(false)
        expect(readFileSync(home.pidPath, "utf8").trim()).toBe(String(process.pid))
        yield* Scope.close(scope, Exit.void)
      }),
    )
  })

  test("a garbage pid file is stale", async () => {
    writeFileSync(home.pidPath, "not a pid\n")
    await run(
      Effect.gen(function* () {
        const { scope, lifecycle } = yield* build
        yield* lifecycle.acquire
        yield* Scope.close(scope, Exit.void)
      }),
    )
  })

  test("a daemon that answers on the socket refuses the start", async () => {
    const server = await listen(home.socketPath)
    writeFileSync(home.pidPath, "4242\n")
    try {
      const error = await run(
        Effect.gen(function* () {
          const { scope, lifecycle } = yield* build
          const result = yield* Effect.flip(lifecycle.acquire)
          yield* Scope.close(scope, Exit.void)
          return result
        }),
      )
      expect(error._tag).toBe("DaemonAlreadyRunning")
      expect(error.socketPath).toBe(home.socketPath)
      expect(error.pid).toBe(4242)
      expect(existsSync(home.socketPath)).toBe(true)
      expect(readFileSync(home.pidPath, "utf8").trim()).toBe("4242")
    } finally {
      await close(server)
    }
  })

  test("a pid file of a live process refuses the start", async () => {
    const child = Bun.spawn(["sleep", "30"])
    writeFileSync(home.pidPath, `${child.pid}\n`)
    try {
      const error = await run(
        Effect.gen(function* () {
          const { scope, lifecycle } = yield* build
          const result = yield* Effect.flip(lifecycle.acquire)
          yield* Scope.close(scope, Exit.void)
          return result
        }),
      )
      expect(error.pid).toBe(child.pid)
      expect(readFileSync(home.pidPath, "utf8").trim()).toBe(String(child.pid))
    } finally {
      child.kill()
    }
  })

  test("of two Lifecycles on one home, only one takes the lock", async () => {
    await run(
      Effect.gen(function* () {
        const a = yield* build
        const b = yield* build
        const results = yield* Effect.all(
          [Effect.exit(a.lifecycle.acquire), Effect.exit(b.lifecycle.acquire)],
          {
            concurrency: "unbounded",
          },
        )
        expect(results.filter(Exit.isSuccess).length).toBe(1)
        yield* Scope.close(a.scope, Exit.void)
        yield* Scope.close(b.scope, Exit.void)
        expect(existsSync(home.pidPath)).toBe(false)
      }),
    )
  })

  test("of many Lifecycles started at once, only one takes the lock and no temp file stays", async () => {
    await run(
      Effect.gen(function* () {
        for (let round = 0; round < 20; round++) {
          const all = yield* Effect.all(Array.from({ length: 8 }, () => build))
          const results = yield* Effect.forEach(all, (x) => Effect.exit(x.lifecycle.acquire), {
            concurrency: "unbounded",
          })
          expect(results.filter(Exit.isSuccess).length).toBe(1)
          expect(readdirSync(root).filter((name) => name.startsWith("daemon.pid."))).toEqual([])
          for (const x of all) yield* Scope.close(x.scope, Exit.void)
          expect(existsSync(home.pidPath)).toBe(false)
        }
      }),
    )
  })

  test("requestShutdown ends the run as a stop", async () => {
    await run(
      Effect.gen(function* () {
        const { scope, lifecycle } = yield* build
        const waiter = yield* Effect.forkChild(lifecycle.awaitEndOfRun)
        yield* lifecycle.requestShutdown
        yield* lifecycle.requestShutdown
        expect(yield* Fiber.join(waiter)).toEqual({ _tag: "StopAsked" })
        expect(yield* lifecycle.awaitEndOfRun).toEqual({ _tag: "StopAsked" })
        yield* Scope.close(scope, Exit.void)
      }),
    )
  })

  test("requestRestart ends the run as a restart; the first ending asked stays", async () => {
    await run(
      Effect.gen(function* () {
        const { scope, lifecycle } = yield* build
        const handover = { guiPort: 53121, signInCode: Redacted.make("code-for-the-new-process") }
        yield* lifecycle.requestRestart(handover)
        yield* lifecycle.requestShutdown
        expect(yield* lifecycle.awaitEndOfRun).toEqual({ _tag: "RestartAsked", handover })
        yield* Scope.close(scope, Exit.void)
      }),
    )
  })

  test("SIGTERM completes awaitEndOfRun, and the scope removes the handler", async () => {
    const before = process.listenerCount("SIGTERM")
    await run(
      Effect.gen(function* () {
        const { scope, lifecycle } = yield* build
        expect(process.listenerCount("SIGTERM")).toBe(before + 1)
        process.emit("SIGTERM")
        yield* lifecycle.awaitEndOfRun
        yield* Scope.close(scope, Exit.void)
      }),
    )
    expect(process.listenerCount("SIGTERM")).toBe(before)
  })

  test("startedAt is the time the Layer was built", async () => {
    const t0 = Date.now()
    await run(
      Effect.gen(function* () {
        const { scope, lifecycle } = yield* build
        expect(lifecycle.startedAt.getTime()).toBeGreaterThanOrEqual(t0)
        expect(lifecycle.startedAt.getTime()).toBeLessThanOrEqual(Date.now())
        yield* Scope.close(scope, Exit.void)
      }),
    )
  })
})
