import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { hostname } from "node:os"

/** What the OS offers to find the device name. Injected in tests. */
export interface DeviceNameSources {
  readonly platform: NodeJS.Platform
  /** Runs a command; gives its trimmed stdout, or undefined when it fails. */
  readonly run: (cmd: string, args: ReadonlyArray<string>) => string | undefined
  readonly readFile: (path: string) => string | undefined
  readonly env: (name: string) => string | undefined
  readonly hostname: () => string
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
export const readDeviceName = (src: DeviceNameSources): string => {
  const fromOs =
    src.platform === "darwin"
      ? nonBlank(src.run("scutil", ["--get", "ComputerName"]))
      : src.platform === "linux"
        ? (nonBlank(src.run("hostnamectl", ["--pretty"])) ??
          prettyFromMachineInfo(src.readFile("/etc/machine-info")))
        : src.platform === "win32"
          ? nonBlank(src.env("COMPUTERNAME"))
          : undefined
  return fromOs ?? nameFromHostname(src.hostname())
}

export const systemDeviceNameSources: DeviceNameSources = {
  platform: process.platform,
  run: (cmd, args) => {
    try {
      return execFileSync(cmd, [...args], {
        encoding: "utf8",
        timeout: 2000,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim()
    } catch {
      return undefined
    }
  },
  readFile: (path) => {
    try {
      return readFileSync(path, "utf8")
    } catch {
      return undefined
    }
  },
  env: (name) => process.env[name],
  hostname,
}
