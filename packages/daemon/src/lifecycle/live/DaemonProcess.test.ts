import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonCoreRpcs, GuiSignInRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { Cause, ConfigProvider, Effect, Exit, Layer, Option, Redacted, Schema } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import {
  Consent,
  DeviceGuard,
  DeviceGuardLive,
  HomeAt,
  SetupDaemonFolderLive,
} from "../../device/index.ts"
import { DaemonClient, DaemonClientUnixSocket } from "../../rpc/index.ts"
import { DaemonProcess } from "../DaemonProcess.ts"
import { makeDaemonProcessLive, selfCommand } from "./DaemonProcessLive.ts"
import { socketAnswers } from "./LifecycleLive.ts"

let root: string
let tempFolder: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-process-"))
  tempFolder = await mkdtemp(join(tmpdir(), "agent-os-process-temp-"))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(tempFolder, { recursive: true, force: true })
})

const UnixSocketRpcs = DaemonCoreRpcs.merge(GuiSignInRpcs)

const RUN_DAEMON = [process.execPath, join(import.meta.dir, "fixtures", "run-daemon.ts")]

const layer = (command: ReadonlyArray<string>) => {
  const env = HomeAt(root).pipe(Layer.provideMerge(BunServices.layer))
  const guard = DeviceGuardLive.pipe(Layer.provideMerge(env))
  const setupDaemonFolder = SetupDaemonFolderLive.pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({ TMPDIR: tempFolder }))),
    Layer.provide(BunServices.layer),
  )
  return Layer.mergeAll(
    makeDaemonProcessLive({ command, startTimeout: "10 seconds" }),
    DaemonClientUnixSocket,
  ).pipe(Layer.provideMerge(setupDaemonFolder), Layer.provideMerge(guard))
}

const run = <A, E>(
  effect: Effect.Effect<A, E, DaemonProcess | DaemonClient | DeviceGuard>,
  command: ReadonlyArray<string> = RUN_DAEMON,
) => Effect.runPromiseExit(effect.pipe(Effect.provide(layer(command))))

const setup = Effect.gen(function* () {
  yield* (yield* DeviceGuard).setup(
    yield* Schema.decodeEffect(Consent)({
      via: "flag",
      at: new Date().toISOString(),
      adoptExisting: false,
    }),
  )
})

describe("DaemonProcessLive", () => {
  test("starts a detached daemon, start again is a no-op, stop via the client", async () => {
    const exit = await run(
      Effect.gen(function* () {
        yield* setup
        const processes = yield* DaemonProcess
        const client = yield* DaemonClient
        const first = yield* processes.start
        expect(first.alreadyRunning).toBe(false)
        expect(first.pid).not.toBe(process.pid)
        const status = yield* client.status
        expect(status.pid).toBe(first.pid)
        expect(status.home).toBe(root)

        const second = yield* processes.start
        expect(second).toEqual({ pid: first.pid, alreadyRunning: true })

        yield* client.shutdown
        expect(yield* client.isRunning).toBe(false)
      }),
    )
    if (Exit.isFailure(exit)) throw new Error(String(exit))
    expect((await stat(join(root, "daemon.log"))).isFile()).toBe(true)
  }, 20_000)

  test("two commands restart at the same time: both stops and both starts work", async () => {
    const exit = await run(
      Effect.gen(function* () {
        yield* setup
        const processes = yield* DaemonProcess
        const client = yield* DaemonClient
        const old = yield* processes.start
        yield* Effect.all([client.shutdown, client.shutdown], { concurrency: 2 })
        const [first, second] = yield* Effect.all([processes.start, processes.start], {
          concurrency: 2,
        })
        const running = yield* client.status
        expect([first.pid, second.pid]).toEqual([running.pid, running.pid])
        expect(running.pid).not.toBe(old.pid)
        expect([first.alreadyRunning, second.alreadyRunning].filter(Boolean)).toHaveLength(1)
        yield* client.shutdown
      }),
    )
    expect(Exit.isSuccess(exit) ? "ok" : String(exit.cause)).toBe("ok")
  })

  test("a restart starts a new daemon process on the same GUI port, which accepts the code of the reply once", async () => {
    const callOverUnixSocket = <A, E>(
      use: (
        client: RpcClient.FromGroup<typeof UnixSocketRpcs, RpcClientError.RpcClientError>,
      ) => Effect.Effect<A, E>,
    ) =>
      Effect.flatMap(RpcClient.make(UnixSocketRpcs), use).pipe(
        Effect.scoped,
        Effect.provide(
          RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
            Layer.provide(RpcSerialization.layerNdjson),
            Layer.provide(BunSocket.layerNet({ path: join(root, "daemon.sock") })),
            Layer.provide(BunServices.layer),
          ),
        ),
      )
    const guiAddressNow = callOverUnixSocket((client) => client["gui.createSignInLink"]()).pipe(
      Effect.map(({ url }) => new URL(Redacted.value(url)).origin),
    )
    const exit = await run(
      Effect.gen(function* () {
        yield* setup
        const client = yield* DaemonClient
        const before = yield* (yield* DaemonProcess).start
        const guiAddressBefore = yield* guiAddressNow
        const { signInCode } = yield* callOverUnixSocket((rpc) =>
          rpc["daemon.restartInNewProcess"](),
        )
        const pidOfTheDaemonNow = client.status.pipe(
          Effect.map((status) => status.pid),
          Effect.orElseSucceed(() => before.pid),
        )
        let pidNow = yield* pidOfTheDaemonNow
        for (let i = 0; i < 200 && pidNow === before.pid; i++) {
          yield* Effect.sleep("50 millis")
          pidNow = yield* pidOfTheDaemonNow
        }
        expect(pidNow).not.toBe(before.pid)
        expect(yield* guiAddressNow).toBe(guiAddressBefore)
        const postCode = Effect.promise(() =>
          fetch(new URL("/session", guiAddressBefore), {
            method: "POST",
            headers: { origin: guiAddressBefore, "content-type": "application/json" },
            body: JSON.stringify({ code: Redacted.value(signInCode) }),
          }).then((response) => response.status),
        )
        expect(yield* postCode).toBe(200)
        expect(yield* postCode).toBe(401)
        yield* client.shutdown
      }),
    )
    expect(Exit.isSuccess(exit) ? "ok" : String(exit.cause)).toBe("ok")
  }, 30_000)

  test("a daemon that exits at start gives DaemonStartFailed with the log tail", async () => {
    const exit = await run(
      Effect.gen(function* () {
        yield* setup
        return yield* (yield* DaemonProcess).start
      }),
      [process.execPath, "-e", "console.error('boom'); process.exit(3)"],
    )
    if (Exit.isSuccess(exit)) throw new Error("expected a failure")
    const error = Option.getOrThrow(Cause.findErrorOption(exit.cause))
    expect(error._tag).toBe("DaemonStartFailed")
    if (error._tag !== "DaemonStartFailed") return
    expect(error.logTail).toContain("boom")
    expect(error.exitCode).toBe(3)
  })

  test("the log says why the daemon stopped at start, as one entry with the reason", async () => {
    const exit = await run(
      Effect.gen(function* () {
        yield* setup
        yield* Effect.promise(() => writeFile(join(root, "agent-os.sqlite"), "not a database"))
        return yield* (yield* DaemonProcess).start
      }),
    )
    expect(Exit.isFailure(exit)).toBe(true)
    expect(await readFile(join(root, "daemon.log"), "utf8")).toMatch(
      /^\S+Z ERROR {3}agent-os daemon stopped with an error\n {2}StateError: .+\n$/,
    )
  }, 20_000)

  test("with no home folder: a setup daemon answers in its own folder; the home folder stays empty", async () => {
    const setupSocket = join(tempFolder, `agent-os-setup-${process.getuid?.()}`, "daemon.sock")
    const exit = await run(
      Effect.gen(function* () {
        const processes = yield* DaemonProcess
        const first = yield* processes.startSetupDaemon
        expect(first.alreadyRunning).toBe(false)
        expect(yield* socketAnswers(setupSocket)).toBe(true)
        const second = yield* processes.startSetupDaemon
        expect(second).toEqual({ pid: first.pid, alreadyRunning: true })
        process.kill(first.pid, "SIGTERM")
        while (yield* socketAnswers(setupSocket)) yield* Effect.sleep("25 millis")
      }),
    )
    if (Exit.isFailure(exit)) throw new Error(String(exit))
    expect(existsSync(join(root, "daemon.log"))).toBe(false)
    expect(existsSync(join(root, ".agent-os-home"))).toBe(false)
  }, 20_000)

  test("refuses before setup and writes nothing", async () => {
    const exit = await run(
      Effect.gen(function* () {
        return yield* (yield* DaemonProcess).start
      }),
    )
    expect(String(exit)).toContain("HomeNotSetUp")
    expect(existsSync(join(root, "daemon.log"))).toBe(false)
  })

  test("selfCommand runs this script with Bun, or the compiled binary alone", () => {
    const command = selfCommand(["daemon", "run"])
    expect(command[0]).toBe(process.execPath)
    expect(command.slice(-2)).toEqual(["daemon", "run"])
  })
})
