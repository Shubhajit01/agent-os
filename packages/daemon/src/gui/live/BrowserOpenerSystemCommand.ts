import { Config, Effect, FileSystem, Layer, Option, Path, Redacted } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { SetupDaemonFolder } from "../../device/index.ts"
import { BrowserNotOpened, BrowserOpener } from "../BrowserOpener.ts"

/** `open` on macOS; `xdg-open` on Linux and other systems. */
export const browserOpenCommandOfThisSystem = (): string =>
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for the operating system name
  process.platform === "darwin" ? "open" : "xdg-open"

/**
 * Chromium browsers that open a page as an app window (`--app`): no address bar, no tabs. Absolute
 * paths on macOS; names looked up in `PATH` on Linux and other systems. The first found is used.
 */
export const appWindowBrowsersOfThisSystem = (): ReadonlyArray<string> =>
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for the operating system name
  process.platform === "darwin"
    ? [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
      ]
    : [
        "google-chrome",
        "google-chrome-stable",
        "microsoft-edge",
        "brave-browser",
        "chromium",
        "chromium-browser",
      ]

/** A page that sends the browser on to `address` at once. */
export const forwardingPage = (address: string): string => {
  const quoted = JSON.stringify(address).replaceAll("<", "\\u003c")
  return `<!doctype html><meta charset="utf-8"><title>Agent OS</title><script>location.replace(${quoted})</script>\n`
}

export interface BrowserOpenerSystemCommandOptions {
  /** The command that opens a file in the default browser. Default: `browserOpenCommandOfThisSystem()`. */
  readonly openCommand?: string
  /** Browsers to try for an app window, before `openCommand`. Default: `appWindowBrowsersOfThisSystem()`. */
  readonly appWindowBrowsers?: ReadonlyArray<string>
}

/**
 * Writes `open-gui.html` (mode 0600) in the private `SetupDaemonFolder` and opens it in an app
 * window of the first Chromium browser found (`--app=file://…`, so the command line holds only the
 * page's path, never the code). With no such browser, or if it does not start, the system command
 * opens the page in the default browser. A sign-in code works only once, so a page left behind is
 * of no use.
 */
export const makeBrowserOpenerSystemCommand = (options: BrowserOpenerSystemCommandOptions = {}) =>
  Layer.effect(
    BrowserOpener,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const setupDaemonFolder = yield* SetupDaemonFolder
      const openCommand = options.openCommand ?? browserOpenCommandOfThisSystem()
      const appWindowBrowsers = options.appWindowBrowsers ?? appWindowBrowsersOfThisSystem()
      const searchPath = yield* Config.String("PATH").pipe(Config.withDefault(""))
      const pagePath = path.join(setupDaemonFolder.path, "open-gui.html")
      const pageAddress = `file://${encodeURI(pagePath)}`

      const notOpened = (reason: string) => new BrowserNotOpened({ reason })

      const writeForwardingPage = (address: Redacted.Redacted<string>) =>
        Effect.gen(function* () {
          yield* setupDaemonFolder.prepare
          // biome-ignore lint/plugin/fs-write-via-guard: the private folder of SetupDaemonFolder (D7), prepared just before
          yield* fs.writeFileString(pagePath, forwardingPage(Redacted.value(address)), {
            mode: 0o600,
          })
        }).pipe(Effect.mapError((e) => notOpened(`could not write ${pagePath}: ${e.message}`)))

      const runOpenCommand = Effect.scoped(
        Effect.gen(function* () {
          const opener = yield* spawner.spawn(
            ChildProcess.make(openCommand, [pagePath], { stdin: "ignore", stdout: "ignore" }),
          )
          return yield* opener.exitCode
        }),
      ).pipe(
        Effect.mapError((e) => notOpened(`could not run ${openCommand}: ${e.message}`)),
        Effect.flatMap((code) =>
          code === 0 ? Effect.void : Effect.fail(notOpened(`${openCommand} exited with ${code}`)),
        ),
      )

      const fileExists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false))

      /** Where the browser is: the path itself, or the first folder of `PATH` that holds the name. */
      const locateBrowser = (browser: string) =>
        path.isAbsolute(browser)
          ? Effect.map(fileExists(browser), (found) =>
              found ? Option.some(browser) : Option.none(),
            )
          : Effect.findFirst(
              searchPath
                .split(":")
                .filter((folder) => folder !== "")
                .map((folder) => path.join(folder, browser)),
              fileExists,
            )

      const findAppWindowBrowser = Effect.gen(function* () {
        for (const browser of appWindowBrowsers) {
          const located = yield* locateBrowser(browser)
          if (Option.isSome(located)) return located
        }
        return Option.none<string>()
      })

      /**
       * Starts the browser detached: when the browser was not running, this process is the
       * browser, which must outlive `agent-os open`.
       */
      const openAppWindow = (browser: string) =>
        Effect.scoped(
          Effect.gen(function* () {
            const handle = yield* spawner.spawn(
              ChildProcess.make(browser, [`--app=${pageAddress}`], {
                detached: true,
                stdin: "ignore",
                stdout: "ignore",
                stderr: "ignore",
              }),
            )
            yield* Effect.asVoid(handle.unref)
          }),
        )

      const openPage = Effect.gen(function* () {
        const browser = yield* findAppWindowBrowser
        if (Option.isNone(browser)) return yield* runOpenCommand
        yield* openAppWindow(browser.value).pipe(Effect.catch(() => runOpenCommand))
      })

      return BrowserOpener.of({
        openInBrowser: (address) => writeForwardingPage(address).pipe(Effect.andThen(openPage)),
      })
    }),
  )
