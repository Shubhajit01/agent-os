import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import * as Net from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { type Duration, Effect, Exit, Fiber, Layer, Schema } from "effect"
import { Consent, DeviceGuard, DeviceGuardLive, HomeAt } from "../../device/index.ts"
import { serveDaemon } from "../../main/index.ts"
import { VERSION } from "../../version.ts"
import { DaemonClient } from "../DaemonClient.ts"
import { makeDaemonClientUnixSocket } from "./DaemonClientUnixSocket.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-client-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const env = (dir: string) => HomeAt(dir).pipe(Layer.provideMerge(BunServices.layer))

const setup = (dir: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup(
        yield* Schema.decodeEffect(Consent)({
          via: "flag",
          at: new Date().toISOString(),
          adoptExisting: false,
        }),
      )
    }).pipe(Effect.provide(DeviceGuardLive.pipe(Layer.provide(env(dir))))),
  )

const run = <A, E>(
  effect: Effect.Effect<A, E, DaemonClient>,
  callTimeout: Duration.Input = "2 seconds",
) =>
  Effect.runPromiseExit(
    effect.pipe(
      Effect.provide(makeDaemonClientUnixSocket({ callTimeout }).pipe(Layer.provide(env(root)))),
    ),
  )

/** Process 1 (init) is always alive, and it is not this daemon: the daemon leaves its pid file. */
const pidOfAnotherLiveProcess = 1

/** The pid of a process that has exited: a pid file with it is stale. */
const pidOfExitedProcess = async () => {
  const exited = Bun.spawn(["true"])
  await exited.exited
  return exited.pid
}

const startServer = Effect.gen(function* () {
  const fiber = yield* Effect.forkDetach(serveDaemon.pipe(Effect.provide(env(root))))
  const client = yield* DaemonClient
  for (let i = 0; i < 100 && !(yield* client.isRunning); i++) yield* Effect.sleep("20 millis")
  return fiber
})

describe("DaemonClientUnixSocket", () => {
  test("no daemon: isRunning is false and calls fail with DaemonNotRunning", async () => {
    const exit = await run(
      Effect.gen(function* () {
        const client = yield* DaemonClient
        expect(yield* client.isRunning).toBe(false)
        return yield* client.status
      }),
    )
    expect(Exit.isFailure(exit)).toBe(true)
    expect(String(exit)).toContain("DaemonNotRunning")
  })

  test("status, doctor, then shutdown waits until the daemon stopped", async () => {
    await setup(root)
    const exit = await run(
      Effect.gen(function* () {
        const client = yield* DaemonClient
        const fiber = yield* startServer
        expect(yield* client.isRunning).toBe(true)
        const status = yield* client.status
        expect(status.version).toBe(VERSION)
        expect(status.home).toBe(root)
        const tools = yield* client.doctor
        expect(tools.find((t) => t.name === "git")?.required).toBe(true)
        yield* client.shutdown
        expect(yield* client.isRunning).toBe(false)
        yield* Fiber.await(fiber)
      }),
      // doctor starts a process per tool, and the daemon starts the forge container and the
      // scheduler at the same time: on a 2-core CI runner one call can pass 2 seconds.
      "10 seconds",
    )
    expect(Exit.isSuccess(exit)).toBe(true)
  })

  test("shutdown waits until the pid file is gone, also when the stop is slow", async () => {
    await setup(root)
    const pidPath = join(root, "daemon.pid")
    let slowStopEndedAt = 0
    const exit = await run(
      Effect.gen(function* () {
        const client = yield* DaemonClient
        const fiber = yield* startServer
        yield* Effect.promise(() => writeFile(pidPath, `${pidOfAnotherLiveProcess}\n`))
        const slowStop = yield* Effect.forkDetach(
          Effect.gen(function* () {
            while (yield* client.isRunning) yield* Effect.sleep("5 millis")
            yield* Effect.sleep("300 millis")
            yield* Effect.promise(() => rm(pidPath, { force: true }))
            slowStopEndedAt = Date.now()
          }),
        )
        yield* client.shutdown
        const shutdownEndedAt = Date.now()
        yield* Fiber.await(slowStop)
        yield* Fiber.await(fiber)
        return shutdownEndedAt
      }),
      "10 seconds",
    )
    expect(Exit.isSuccess(exit)).toBe(true)
    if (Exit.isSuccess(exit)) expect(exit.value).toBeGreaterThanOrEqual(slowStopEndedAt)
  })

  test("shutdown does not wait for a stale pid file of a process that has exited", async () => {
    await setup(root)
    const stalePid = await pidOfExitedProcess()
    const exit = await run(
      Effect.gen(function* () {
        const client = yield* DaemonClient
        const fiber = yield* startServer
        yield* Effect.promise(() => writeFile(join(root, "daemon.pid"), `${stalePid}\n`))
        yield* client.shutdown
        yield* Fiber.await(fiber)
      }).pipe(
        Effect.provide(
          makeDaemonClientUnixSocket({ stopTimeout: "2 seconds" }).pipe(Layer.provide(env(root))),
        ),
      ),
      "10 seconds",
    )
    expect(Exit.isSuccess(exit)).toBe(true)
  })

  test("something on the socket that does not reply gives DaemonUnreachable", async () => {
    const path = join(root, "daemon.sock")
    const sockets = new Set<Net.Socket>()
    const server = Net.createServer((s) => {
      sockets.add(s)
    })
    await new Promise<void>((resolve) => server.listen(path, resolve))
    try {
      const exit = await run(
        Effect.gen(function* () {
          return yield* (yield* DaemonClient).status
        }),
        "200 millis",
      )
      expect(Exit.isFailure(exit)).toBe(true)
      expect(String(exit)).toContain("DaemonUnreachable")
    } finally {
      for (const s of sockets) s.destroy()
      await new Promise((resolve) => server.close(resolve))
    }
  })

  test("project calls over the socket: list, and init outside a repo", async () => {
    await setup(root)
    const exit = await run(
      Effect.gen(function* () {
        const fiber = yield* startServer
        const client = yield* DaemonClient
        expect(yield* client.projectList).toEqual([])
        const init = yield* Effect.flip(client.projectInit({ path: root }))
        expect(init._tag).toBe("ApiError")
        if (init._tag === "ApiError") expect(init.code).toBe("NotAGitRepo")
        yield* client.shutdown
        yield* Fiber.await(fiber)
      }),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
  })

  test("forge calls over the socket: ApiError passes through with the daemon error tag", async () => {
    await setup(root)
    const exit = await run(
      Effect.gen(function* () {
        const client = yield* DaemonClient
        const fiber = yield* startServer
        const status = yield* Effect.flip(client.forgeStatus)
        expect(status._tag).toBe("ApiError")
        if (status._tag === "ApiError") expect(status.code).toBe("ForgeNotConnected")
        const disconnect = yield* Effect.flip(client.forgeDisconnect)
        expect(disconnect._tag).toBe("ApiError")
        if (disconnect._tag === "ApiError") expect(disconnect.code).toBe("ForgeNotConnected")
        yield* client.shutdown
        yield* Fiber.await(fiber)
      }),
    )
    expect(Exit.isSuccess(exit)).toBe(true)
  })
})
