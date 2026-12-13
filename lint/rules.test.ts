import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

/**
 * Runs Biome with the repo's biome.json and lint/ plugins on small files in a temp copy of the
 * repo layout, and checks which rules fire. This keeps the rules themselves tested.
 */

const ROOT = join(import.meta.dir, "..")
let dir = ""

const files: Record<string, string> = {
  "packages/demo/src/BadImports.ts": [
    'import { readFile } from "node:fs/promises"',
    'import { hostname } from "os"',
    'import { ulid } from "ulid"',
    "export const all = [readFile, hostname, ulid]",
  ].join("\n"),
  "packages/demo/src/ThingLive.ts": [
    'import { ulid } from "ulid"',
    'import { Effect } from "effect"',
    'import { DaemonCoreRpcs } from "@agent-os/protocol"',
    'import { BunServices } from "@effect/platform-bun"',
    'import { x } from "./x.ts"',
    "export const ok = [ulid, Effect, DaemonCoreRpcs, BunServices, x]",
  ].join("\n"),
  "packages/demo/src/BadGlobals.ts": [
    'export const a = Bun.which("git")',
    "export const b = process.env.HOME",
  ].join("\n"),
  "packages/demo/src/BadHome.ts": [
    'import { Config } from "effect"',
    'export const home = Config.String("HOME")',
  ].join("\n"),
  "packages/demo/src/BadWrite.ts": [
    'import { HashMap } from "effect"',
    'export const write = (fs: any) => fs.writeFileString("/tmp/x", "y")',
    "export const notWrite = (m: any) => HashMap.remove(m, 1)",
  ].join("\n"),
  "packages/demo/src/BadRun.ts": [
    'import { Effect } from "effect"',
    "export const x = Effect.runSync(Effect.void)",
  ].join("\n"),
  "packages/demo/src/BadName.ts": [
    "export const DaemonClientLive = 1",
    "export const DaemonClientUnixSocket = 2",
    "export const DaemonHandlersLive = 3",
  ].join("\n"),
  "packages/demo/src/Allowed.ts": [
    "// biome-ignore lint/style/noRestrictedGlobals: Effect has no PATH lookup",
    'export const a = Bun.which("git")',
  ].join("\n"),
  "packages/demo/test/Clock.test.ts": [
    'import { Effect, TestClock } from "effect"',
    "export const t = TestClock",
    "export const x = Effect.runSync(Effect.void)",
  ].join("\n"),
  "packages/demo/test/NoClock.test.ts": [
    'import { Effect } from "effect"',
    'import { readFile } from "node:fs/promises"',
    "export const x = [Effect.runSync(Effect.void), readFile]",
  ].join("\n"),
}

interface Diagnostic {
  readonly category: string
  readonly location: { readonly path: string }
}

let diagnostics: ReadonlyArray<Diagnostic> = []

/** Rule names that fired in `file`, sorted, one per diagnostic. */
const rulesIn = (file: string): ReadonlyArray<string> =>
  diagnostics
    .filter((d) => d.location.path.endsWith(file))
    .map((d) => d.category)
    .sort()

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "agent-os-lint-"))
  await cp(join(ROOT, "biome.json"), join(dir, "biome.json"))
  await cp(join(ROOT, "lint"), join(dir, "lint"), { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(dir, path, ".."), { recursive: true })
    await writeFile(join(dir, path), `${text}\n`)
  }
  const proc = Bun.spawn(
    [
      join(ROOT, "node_modules/.bin/biome"),
      "lint",
      "--reporter=json",
      "--max-diagnostics=none",
      ".",
    ],
    { cwd: dir, stdout: "pipe", stderr: "pipe" },
  )
  const out = await new Response(proc.stdout).text()
  await proc.exited
  diagnostics = (JSON.parse(out) as { diagnostics: ReadonlyArray<Diagnostic> }).diagnostics
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe("lint rules", () => {
  test("src: no node:* or Node built-ins, no third-party libs outside *Live.ts", () => {
    expect(rulesIn("BadImports.ts")).toEqual([
      "lint/style/noRestrictedImports",
      "lint/style/noRestrictedImports",
      "lint/style/noRestrictedImports",
      "lint/style/useNodejsImportProtocol",
    ])
  })

  test("*Live.ts may import third-party libs; effect, @effect, @agent-os and relative are fine", () => {
    expect(rulesIn("ThingLive.ts")).toEqual([])
  })

  test("src: no Bun or process globals", () => {
    expect(rulesIn("BadGlobals.ts")).toEqual([
      "lint/style/noRestrictedGlobals",
      "lint/style/noRestrictedGlobals",
    ])
  })

  test("src: $HOME only in Home and DeviceGuard", () => {
    expect(rulesIn("BadHome.ts")).toEqual(["plugin"])
  })

  test("src: FileSystem writes only in approved modules; HashMap.remove is not a write", () => {
    expect(rulesIn("BadWrite.ts")).toEqual(
      ["lint/suspicious/noExplicitAny", "lint/suspicious/noExplicitAny", "plugin"].sort(),
    )
  })

  test("src: no Effect.run*", () => {
    expect(rulesIn("BadRun.ts")).toEqual(["plugin"])
  })

  test("src: client and server Layers name the transport, not Live", () => {
    expect(rulesIn("BadName.ts")).toEqual(["plugin"])
  })

  test("a biome-ignore with a reason allows one use", () => {
    expect(rulesIn("Allowed.ts")).toEqual([])
  })

  test("tests: no Effect.runSync in a file that uses TestClock", () => {
    expect(rulesIn("Clock.test.ts")).toEqual(["plugin"])
  })

  test("tests are out of scope for the src rules", () => {
    expect(rulesIn("NoClock.test.ts")).toEqual([])
  })
})
