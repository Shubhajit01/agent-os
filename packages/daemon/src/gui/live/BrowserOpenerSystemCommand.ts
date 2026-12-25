import { Effect, FileSystem, Layer, Path, Redacted } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { SetupDaemonFolder } from "../../device/index.ts"
import { BrowserNotOpened, BrowserOpener } from "../BrowserOpener.ts"

/** `open` on macOS; `xdg-open` on Linux and other systems. */
export const browserOpenCommandOfThisSystem = (): string =>
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no service for the operating system name
  process.platform === "darwin" ? "open" : "xdg-open"

/** A page that sends the browser on to `address` at once. */
export const forwardingPage = (address: string): string => {
  const quoted = JSON.stringify(address).replaceAll("<", "\\u003c")
  return `<!doctype html><meta charset="utf-8"><title>Agent OS</title><script>location.replace(${quoted})</script>\n`
}

export interface BrowserOpenerSystemCommandOptions {
  /** The command that opens a file in the default browser. Default: `browserOpenCommandOfThisSystem()`. */
  readonly openCommand?: string
}

/**
 * Writes `open-gui.html` (mode 0600) in the private `SetupDaemonFolder` and opens it with the
 * system command. A sign-in code works only once, so a page left behind is of no use.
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
      const pagePath = path.join(setupDaemonFolder.path, "open-gui.html")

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

      return BrowserOpener.of({
        openInBrowser: (address) =>
          writeForwardingPage(address).pipe(Effect.andThen(runOpenCommand)),
      })
    }),
  )
