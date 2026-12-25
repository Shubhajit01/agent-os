import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, Layer, Redacted } from "effect"
import { DeviceGuardLive, HomeAt, SetupDaemonFolderLive } from "../../device/index.ts"
import { BrowserNotOpened, BrowserOpener } from "../../gui/index.ts"
import { GuiLauncher } from "../GuiLauncher.ts"
import { makeDaemonProcessLive } from "./DaemonProcessLive.ts"
import { GuiLauncherLive } from "./GuiLauncherLive.ts"

let root: string
let tempFolder: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-launcher-"))
  tempFolder = await mkdtemp(join(tmpdir(), "agent-os-launcher-temp-"))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(tempFolder, { recursive: true, force: true })
})

const RUN_DAEMON = [process.execPath, join(import.meta.dir, "fixtures", "run-daemon.ts")]

const layer = (browserOpener: BrowserOpener["Service"]) => {
  const platform = Layer.mergeAll(
    HomeAt(root),
    SetupDaemonFolderLive.pipe(
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({ TMPDIR: tempFolder }))),
    ),
  ).pipe(Layer.provideMerge(BunServices.layer))
  return GuiLauncherLive.pipe(
    Layer.provide(makeDaemonProcessLive({ command: RUN_DAEMON, startTimeout: "10 seconds" })),
    Layer.provide(Layer.succeed(BrowserOpener, browserOpener)),
    Layer.provideMerge(DeviceGuardLive),
    Layer.provideMerge(platform),
  )
}

const setupDaemonPid = () =>
  Number.parseInt(
    readFileSync(join(tempFolder, `agent-os-setup-${process.getuid?.()}`, "daemon.pid"), "utf8"),
    10,
  )

describe("GuiLauncherLive", () => {
  test("with no home folder: starts the setup daemon and opens its sign-in link", async () => {
    const openedAddresses: Array<string> = []
    const opened = await Effect.runPromise(
      Effect.flatMap(GuiLauncher, (launcher) => launcher.openGui).pipe(
        Effect.provide(
          layer({
            openInBrowser: (address) =>
              Effect.sync(() => void openedAddresses.push(Redacted.value(address))),
          }),
        ),
      ),
    )
    process.kill(setupDaemonPid(), "SIGTERM")
    expect(opened).toEqual({ _tag: "OpenedInBrowser" })
    expect(openedAddresses).toHaveLength(1)
    expect(openedAddresses[0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#code=.+/)
    expect(existsSync(join(root, ".agent-os-home"))).toBe(false)
  }, 20_000)

  test("with no browser: gives the sign-in link to show", async () => {
    const opened = await Effect.runPromise(
      Effect.flatMap(GuiLauncher, (launcher) => launcher.openGui).pipe(
        Effect.provide(
          layer({
            openInBrowser: () => Effect.fail(new BrowserNotOpened({ reason: "no xdg-open" })),
          }),
        ),
      ),
    )
    process.kill(setupDaemonPid(), "SIGTERM")
    expect(opened._tag).toBe("BrowserNotOpened")
    if (opened._tag !== "BrowserNotOpened") return
    expect(opened.reason).toBe("no xdg-open")
    expect(Redacted.value(opened.signInLink)).toContain("#code=")
  }, 20_000)
})
