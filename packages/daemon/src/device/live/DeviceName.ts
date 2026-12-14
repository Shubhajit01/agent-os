// biome-ignore lint/style/noRestrictedImports: Effect has no hostname API
import { hostname } from "node:os"
import { Config, Effect, FileSystem, Option } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

/** What the OS offers to find the device name. Injected in tests. None of these fail. */
export interface DeviceNameSources {
  readonly platform: NodeJS.Platform
  /** Runs a command; gives its trimmed stdout, or undefined when it fails. */
  readonly run: (cmd: string, args: ReadonlyArray<string>) => Effect.Effect<string | undefined>
  readonly readFile: (path: string) => Effect.Effect<string | undefined>
  readonly env: (name: string) => Effect.Effect<string | undefined>
  readonly hostname: Effect.Effect<string>
}

/** Turns a hostname into a short device name: "Shubhajits-MBP.local" -> "Shubhajits-MBP". */
export const nameFromHostname = (host: string) => {
  const name = host.trim().replace(/\.(local|lan|home|localdomain)$/i, "")
  return name === "" ? "device" : name
}

const nonBlank = (s: string | undefined) => (s && s.trim() !== "" ? s.trim() : undefined)

/** `PRETTY_HOSTNAME=...` from /etc/machine-info (quotes optional). */
const prettyFromMachineInfo = (text: string | undefined) => {
  const line = text?.split("\n").find((l) => l.startsWith("PRETTY_HOSTNAME="))
  return nonBlank(line?.slice("PRETTY_HOSTNAME=".length).replace(/^["']|["']$/g, ""))
}

/**
 * The name the user gave this device in the OS:
 * - macOS: System Settings > General > Sharing > Computer Name (`scutil --get ComputerName`)
 * - Linux: the pretty hostname (`hostnamectl --pretty`, or /etc/machine-info)
 * - Windows: the computer name (`COMPUTERNAME`)
 * Falls back to the hostname without a local domain suffix.
 */
export const readDeviceName = (src: DeviceNameSources): Effect.Effect<string> =>
  Effect.gen(function* () {
    const fromOs =
      src.platform === "darwin"
        ? nonBlank(yield* src.run("scutil", ["--get", "ComputerName"]))
        : src.platform === "linux"
          ? (nonBlank(yield* src.run("hostnamectl", ["--pretty"])) ??
            prettyFromMachineInfo(yield* src.readFile("/etc/machine-info")))
          : src.platform === "win32"
            ? nonBlank(yield* src.env("COMPUTERNAME"))
            : undefined
    return fromOs ?? nameFromHostname(yield* src.hostname)
  })

/**
 * The real sources, on Effect services: commands through `ChildProcessSpawner` (2 s limit),
 * files through `FileSystem`, variables through `Config`. Effect has no hostname API, so the
 * last fallback uses `os.hostname()`.
 */
export const systemDeviceNameSources: Effect.Effect<
  DeviceNameSources,
  never,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const fs = yield* FileSystem.FileSystem
  return {
    // biome-ignore lint/style/noRestrictedGlobals: Effect has no API for this (OS platform)
    platform: process.platform,
    run: (cmd, args) =>
      spawner.string(ChildProcess.make(cmd, args, { stdin: "ignore", stderr: "ignore" })).pipe(
        Effect.map((out) => out.trim()),
        Effect.timeoutOption("2 seconds"),
        Effect.map(Option.getOrUndefined),
        Effect.orElseSucceed(() => undefined),
      ),
    readFile: (path) => fs.readFileString(path).pipe(Effect.orElseSucceed(() => undefined)),
    env: (name) =>
      Config.option(Config.String(name)).pipe(
        Effect.map(Option.getOrUndefined),
        Effect.orElseSucceed(() => undefined),
      ),
    hostname: Effect.sync(hostname),
  }
})
