import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonCoreRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { Effect, Exit, Fiber, Layer, Schema } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { serveDaemon } from "../../src/api/DaemonMain.ts"
import { Consent, DeviceGuard } from "../../src/platform/DeviceGuard.ts"
import { DeviceGuardLive } from "../../src/platform/DeviceGuardLive.ts"
import { HomeAt } from "../../src/platform/HomeLive.ts"
import { socketAnswers } from "../../src/platform/LifecycleLive.ts"
import { VERSION } from "../../src/version.ts"

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-server-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const socket = () => join(root, "daemon.sock")

const env = (dir: string) => HomeAt(dir).pipe(Layer.provideMerge(BunServices.layer))

const setup = (dir: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup(
        Schema.decodeUnknownSync(Consent)({
          via: "flag",
          at: new Date().toISOString(),
          adoptExisting: false,
        }),
      )
    }).pipe(Effect.provide(DeviceGuardLive.pipe(Layer.provide(env(dir))))),
  )

type Client = RpcClient.FromGroup<typeof DaemonCoreRpcs, RpcClientError.RpcClientError>

const withClient = <A, E>(use: (c: Client) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    return yield* use(yield* RpcClient.make(DaemonCoreRpcs))
  }).pipe(
    Effect.scoped,
    Effect.provide(
      RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocket.layerNet({ path: socket() })),
        Layer.provide(BunServices.layer),
      ),
    ),
  )

/** Starts the server in a fiber and waits until the socket answers. */
const start = Effect.gen(function* () {
  const fiber = yield* Effect.forkDetach(serveDaemon.pipe(Effect.provide(env(root))))
  for (let i = 0; i < 100; i++) {
    if (yield* socketAnswers(socket())) return fiber
    yield* Effect.sleep("20 millis")
  }
  return fiber
})

describe("DaemonServerUnixSocket", () => {
  test("serves status and doctor, then stops on shutdown and cleans up", async () => {
    await setup(root)
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* start
        const status = yield* withClient((c) => c["daemon.status"]())
        expect(status.version).toBe(VERSION)
        expect(status.pid).toBe(process.pid)
        expect(status.home).toBe(root)
        expect(status.deviceId).toMatch(/^dmn_/)
        expect(status.deviceName.length).toBeGreaterThan(0)

        const tools = yield* withClient((c) => c["daemon.doctor"]())
        expect(tools.map((t) => t.name)).toEqual(["git", "docker", "claude-agent-acp", "codex-acp"])
        expect(tools.find((t) => t.name === "git")?.required).toBe(true)

        yield* withClient((c) => c["daemon.shutdown"]())
        const exit = yield* Fiber.await(fiber)
        expect(Exit.isSuccess(exit)).toBe(true)
      }),
    )
    await expect(stat(socket())).rejects.toThrow()
    await expect(stat(join(root, "daemon.pid"))).rejects.toThrow()
  })

  test("refuses to start before setup (device guard)", async () => {
    const exit = await Effect.runPromiseExit(serveDaemon.pipe(Effect.provide(env(root))))
    expect(Exit.isFailure(exit)).toBe(true)
    expect(String(exit)).toContain("HomeNotSetUp")
    expect(await Effect.runPromise(socketAnswers(socket()))).toBe(false)
  })

  test("a second daemon on the same home is refused", async () => {
    await setup(root)
    await Effect.runPromise(
      Effect.gen(function* () {
        const first = yield* start
        const second = yield* Effect.exit(serveDaemon.pipe(Effect.provide(env(root))))
        expect(Exit.isFailure(second)).toBe(true)
        expect(String(second)).toContain("DaemonAlreadyRunning")
        const status = yield* withClient((c) => c["daemon.status"]())
        expect(status.pid).toBe(process.pid)
        yield* withClient((c) => c["daemon.shutdown"]())
        yield* Fiber.await(first)
      }),
    )
  })
})
