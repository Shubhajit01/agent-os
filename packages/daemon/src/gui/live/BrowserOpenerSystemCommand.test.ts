import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, Exit, Layer, Redacted } from "effect"
import { SetupDaemonFolderLive } from "../../device/index.ts"
import { BrowserOpener } from "../BrowserOpener.ts"
import { forwardingPage, makeBrowserOpenerSystemCommand } from "./BrowserOpenerSystemCommand.ts"

let tempFolder: string
beforeEach(async () => {
  tempFolder = await mkdtemp(join(tmpdir(), "agent-os-browser-"))
})
afterEach(() => rm(tempFolder, { recursive: true, force: true }))

const openWith = (
  openCommand: string,
  address: string,
  appWindowBrowsers: ReadonlyArray<string> = [],
) =>
  Effect.runPromiseExit(
    Effect.flatMap(BrowserOpener, (opener) => opener.openInBrowser(Redacted.make(address))).pipe(
      Effect.provide(
        makeBrowserOpenerSystemCommand({ openCommand, appWindowBrowsers }).pipe(
          Layer.provide(SetupDaemonFolderLive),
          Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({ TMPDIR: tempFolder }))),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

const pagePath = () => join(tempFolder, `agent-os-setup-${process.getuid?.()}`, "open-gui.html")

describe("BrowserOpenerSystemCommand", () => {
  test("opens a private page that forwards to the address", async () => {
    const exit = await openWith("true", "http://127.0.0.1:4000/#code=abc")
    expect(Exit.isSuccess(exit)).toBe(true)
    expect(await readFile(pagePath(), "utf8")).toContain('"http://127.0.0.1:4000/#code=abc"')
    expect((await stat(pagePath())).mode & 0o777).toBe(0o600)
  })

  test("a Chromium browser opens the page as an app window; its command line has the page, not the code", async () => {
    const argumentsFile = join(tempFolder, "browser-arguments.txt")
    const fakeBrowser = join(tempFolder, "fake-chrome")
    await writeFile(fakeBrowser, `#!/bin/sh\necho "$@" > "${argumentsFile}"\n`, { mode: 0o700 })
    const exit = await openWith("false", "http://127.0.0.1:4000/#code=abc", [
      join(tempFolder, "no-such-browser"),
      fakeBrowser,
    ])
    expect(Exit.isSuccess(exit)).toBe(true)
    let browserArguments = ""
    for (let i = 0; i < 100 && browserArguments === ""; i++) {
      await Bun.sleep(20)
      browserArguments = await readFile(argumentsFile, "utf8").catch(() => "")
    }
    expect(browserArguments.trim()).toBe(`--app=file://${pagePath()}`)
    expect(browserArguments).not.toContain("code=abc")
  })

  test("with no Chromium browser, the open command opens the page", async () => {
    const exit = await openWith("false", "http://127.0.0.1:4000/#code=abc", [
      join(tempFolder, "no-such-browser"),
      "agent-os-no-such-browser",
    ])
    expect(String(exit)).toContain("BrowserNotOpened")
  })

  test("a failed open command gives BrowserNotOpened", async () => {
    const exit = await openWith("false", "http://127.0.0.1:4000/#code=abc")
    expect(String(exit)).toContain("BrowserNotOpened")
  })

  test("a missing open command gives BrowserNotOpened", async () => {
    const exit = await openWith("agent-os-no-such-command", "http://127.0.0.1:4000/#code=abc")
    expect(String(exit)).toContain("BrowserNotOpened")
  })

  test("the forwarding page cannot end its script early", () => {
    expect(forwardingPage("http://x/#</script><b>")).not.toContain("</script><b>")
  })
})
