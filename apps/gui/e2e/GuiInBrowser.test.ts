import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  Consent,
  DeviceGuard,
  DeviceGuardLive,
  HomeAt,
  serveDaemon,
  socketAnswers,
} from "@agent-os/daemon"
import { DaemonCoreRpcs, GuiSignInRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { ConfigProvider, Effect, Fiber, Layer, Redacted, Schema } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { type Browser, chromium } from "playwright"

const guiFolder = join(import.meta.dir, "..")
let root: string
let browser: Browser
let daemonFiber: Fiber.Fiber<unknown, unknown>

const env = () => HomeAt(root).pipe(Layer.provideMerge(BunServices.layer))
const socket = () => join(root, "daemon.sock")
const UnixSocketRpcs = DaemonCoreRpcs.merge(GuiSignInRpcs)

const callOverUnixSocket = <A, E>(
  use: (
    client: RpcClient.FromGroup<typeof UnixSocketRpcs, RpcClientError.RpcClientError>,
  ) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.flatMap(RpcClient.make(UnixSocketRpcs), use).pipe(
      Effect.scoped,
      Effect.provide(
        RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
          Layer.provide(RpcSerialization.layerNdjson),
          Layer.provide(BunSocket.layerNet({ path: socket() })),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

const newSignInLink = async () =>
  Redacted.value((await callOverUnixSocket((client) => client["gui.createSignInLink"]())).url)

let daemonStopped = false
const stopDaemon = async () => {
  if (daemonStopped) return
  daemonStopped = true
  await callOverUnixSocket((client) => client["daemon.shutdown"]())
  await Effect.runPromise(Fiber.await(daemonFiber))
}

beforeAll(async () => {
  const build = Bun.spawnSync(["bunx", "vite", "build", "--logLevel", "error"], { cwd: guiFolder })
  if (build.exitCode !== 0) throw new Error(build.stderr.toString())
  root = await mkdtemp(join(tmpdir(), "agent-os-gui-e2e-"))
  await Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup(
        yield* Schema.decodeEffect(Consent)({
          via: "flag",
          at: new Date().toISOString(),
          adoptExisting: false,
        }),
      )
    }).pipe(Effect.provide(DeviceGuardLive.pipe(Layer.provide(env())))),
  )
  const builtGuiFiles = ConfigProvider.fromEnvRecord({
    AGENT_OS_GUI_FILES: join(guiFolder, "dist"),
  })
  daemonFiber = Effect.runFork(
    serveDaemon.pipe(Effect.provide(Layer.mergeAll(env(), ConfigProvider.layer(builtGuiFiles)))),
  )
  for (let i = 0; i < 100 && !(await Effect.runPromise(socketAnswers(socket()))); i++) {
    await Bun.sleep(20)
  }
  browser = await chromium.launch()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await stopDaemon()
  await rm(root, { recursive: true, force: true })
})

describe("the GUI in a browser", () => {
  test("a sign-in link opens the app, then the code leaves the address", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Requirements" })
      .waitFor()
    await page.getByRole("img", { name: "Daemon running" }).waitFor()
    expect(new URL(page.url()).hash).toBe("")
    await page.getByRole("link", { name: "Tasks" }).click()
    await page.getByRole("heading", { name: "Tasks" }).waitFor()
    await page.reload()
    await page.getByRole("img", { name: "Daemon running" }).waitFor()
    await page.close()
  }, 30_000)

  test("a tab with no sign-in asks for agent-os open", async () => {
    const origin = new URL(await newSignInLink()).origin
    const page = await browser.newPage()
    await page.goto(origin)
    await page.getByRole("heading", { name: "Connect to Agent OS" }).waitFor()
    await page.close()
  }, 30_000)

  test("a used sign-in link does not work again", async () => {
    const link = await newSignInLink()
    const first = await browser.newPage()
    await first.goto(link)
    await first.getByRole("img", { name: "Daemon running" }).waitFor()
    const second = await browser.newPage()
    await second.goto(link)
    await second.getByRole("heading", { name: "Connect to Agent OS" }).waitFor()
    await first.close()
    await second.close()
  }, 30_000)

  test("an open tab shows when the daemon stops", async () => {
    const page = await browser.newPage()
    await page.goto(await newSignInLink())
    await page.getByRole("img", { name: "Daemon running" }).waitFor()
    await stopDaemon()
    await page.getByRole("heading", { name: "The daemon stopped answering" }).waitFor()
    await page.close()
  }, 30_000)
})
