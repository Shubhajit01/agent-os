import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonCoreRpcs, GuiSignInRpcs, SetupRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { ConfigProvider, Effect, Fiber, Layer, Redacted } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { HomeAt } from "../device/index.ts"
import { socketAnswers } from "../lifecycle/index.ts"
import { serveDaemonWithSetupMode } from "./DaemonMain.ts"

let parent: string
let home: string
let tempFolder: string
beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "agent-os-setup-mode-"))
  home = join(parent, "home")
  tempFolder = parent
})
afterEach(() => rm(parent, { recursive: true, force: true }))

const setupDaemonSocket = () =>
  join(tempFolder, `agent-os-setup-${process.getuid?.()}`, "daemon.sock")
const fullDaemonSocket = () => join(home, "daemon.sock")

const UnixSocketRpcs = DaemonCoreRpcs.merge(GuiSignInRpcs)

const callOverUnixSocket = <A, E>(
  socketPath: string,
  use: (
    client: RpcClient.FromGroup<typeof UnixSocketRpcs, RpcClientError.RpcClientError>,
  ) => Effect.Effect<A, E>,
) =>
  Effect.flatMap(RpcClient.make(UnixSocketRpcs), use).pipe(
    Effect.scoped,
    Effect.provide(
      RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocket.layerNet({ path: socketPath })),
        Layer.provide(BunServices.layer),
      ),
    ),
  )

const GuiRpcs = SetupRpcs.merge(DaemonCoreRpcs)

/** An RPC client over the GUI WebSocket, as the page has one: with our Origin and a token. */
const callOverWebSocket = <A, E>(
  signInLink: URL,
  token: string,
  use: (
    client: RpcClient.FromGroup<typeof GuiRpcs, RpcClientError.RpcClientError>,
  ) => Effect.Effect<A, E>,
) => {
  const address = new URL(`/rpc?token=${token}`, signInLink.origin)
  address.protocol = "ws:"
  const webSocketWithOurOrigin = Layer.succeed(Socket.WebSocketConstructor)(
    (url) => new WebSocket(url, { headers: { origin: signInLink.origin } } as never) as never,
  )
  return Effect.flatMap(RpcClient.make(GuiRpcs), use).pipe(
    Effect.scoped,
    Effect.provide(
      RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerJson),
        Layer.provide(Socket.layerWebSocket(address.href)),
        Layer.provide(webSocketWithOurOrigin),
      ),
    ),
  )
}

const waitUntilAnswers = async (socketPath: string) => {
  for (let i = 0; i < 200 && !(await Effect.runPromise(socketAnswers(socketPath))); i++) {
    await Bun.sleep(20)
  }
}

const signIn = async (signInLink: URL) => {
  const code = new URLSearchParams(signInLink.hash.slice(1)).get("code") ?? ""
  const response = await fetch(new URL("/session", signInLink.origin), {
    method: "POST",
    headers: { origin: signInLink.origin, "content-type": "application/json" },
    body: JSON.stringify({ code }),
  })
  return ((await response.json()) as { token: string }).token
}

const startDaemon = (setup: boolean) =>
  Effect.runFork(
    serveDaemonWithSetupMode({ setup }).pipe(
      Effect.provide(
        Layer.mergeAll(
          HomeAt(home).pipe(Layer.provideMerge(BunServices.layer)),
          ConfigProvider.layer(ConfigProvider.fromEnvRecord({ TMPDIR: tempFolder })),
        ),
      ),
    ),
  )

describe("setup mode", () => {
  test("the GUI sets up the home folder, and the same tab then talks to the full daemon", async () => {
    const fiber = startDaemon(true)
    await waitUntilAnswers(setupDaemonSocket())
    const { url } = await Effect.runPromise(
      callOverUnixSocket(setupDaemonSocket(), (client) => client["gui.createSignInLink"]()),
    )
    const signInLink = new URL(Redacted.value(url))
    const token = await signIn(signInLink)

    const beforeConsent = await Effect.runPromise(
      callOverWebSocket(signInLink, token, (client) => client["setup.status"]()),
    )
    const statusCallIsRefused = await Effect.runPromise(
      callOverWebSocket(signInLink, token, (client) =>
        Effect.exit(Effect.timeout(client["daemon.status"](), "1 second")),
      ),
    )
    const accepted = await Effect.runPromise(
      callOverWebSocket(signInLink, token, (client) =>
        client["setup.accept"]({ adoptExisting: false }),
      ),
    )
    await waitUntilAnswers(fullDaemonSocket())
    const fullDaemonStatus = await Effect.runPromise(
      callOverWebSocket(signInLink, token, (client) => client["daemon.status"]()),
    )
    const fullDaemonSetupStatus = await Effect.runPromise(
      callOverWebSocket(signInLink, token, (client) => client["setup.status"]()),
    )
    await Effect.runPromise(
      callOverUnixSocket(fullDaemonSocket(), (client) => client["daemon.shutdown"]()),
    )
    await Effect.runPromise(Fiber.await(fiber))

    expect(beforeConsent).toEqual({ _tag: "WaitingForConsent", home })
    expect(statusCallIsRefused._tag).toBe("Failure")
    expect(accepted).toEqual({ _tag: "Ready", home })
    expect(fullDaemonStatus.home).toBe(home)
    expect(fullDaemonSetupStatus).toEqual({ _tag: "Ready", home })
    expect(await Bun.file(join(home, "daemon.log")).text()).toContain("agent-os daemon stopping")
  })

  test("a stop before consent ends the process and makes no home folder", async () => {
    const fiber = startDaemon(true)
    await waitUntilAnswers(setupDaemonSocket())
    await Effect.runPromise(
      callOverUnixSocket(setupDaemonSocket(), (client) => client["daemon.shutdown"]()),
    )
    const exit = await Effect.runPromise(Fiber.await(fiber))
    expect(exit._tag).toBe("Success")
    expect(await Bun.file(join(home, ".agent-os-home")).exists()).toBe(false)
  })

  test("after a setup, the log of the home folder says why the full daemon stopped", async () => {
    await Bun.write(join(home, "agent-os.sqlite"), "not a database")
    const setupDaemon = Bun.spawn(
      [
        process.execPath,
        join(import.meta.dir, "../lifecycle/live/fixtures/run-daemon.ts"),
        "--setup",
      ],
      {
        env: { ...process.env, AGENT_OS_HOME: home, TMPDIR: tempFolder },
        stdout: Bun.file(join(parent, "setup-daemon.log")),
      },
    )
    await waitUntilAnswers(setupDaemonSocket())
    const { url } = await Effect.runPromise(
      callOverUnixSocket(setupDaemonSocket(), (client) => client["gui.createSignInLink"]()),
    )
    const signInLink = new URL(Redacted.value(url))
    const token = await signIn(signInLink)
    await Effect.runPromise(
      callOverWebSocket(signInLink, token, (client) =>
        client["setup.accept"]({ adoptExisting: true }),
      ),
    )
    expect(await setupDaemon.exited).toBe(1)
    expect(await Bun.file(join(home, "daemon.log")).text()).toMatch(
      /ERROR {3}agent-os daemon stopped with an error\n {2}StateError: ./,
    )
  }, 20_000)

  test("without --setup and no home folder, the daemon stops with HomeNotSetUp", async () => {
    const exit = await Effect.runPromise(Fiber.await(startDaemon(false)))
    expect(JSON.stringify(exit)).toContain("HomeNotSetUp")
  })
})
