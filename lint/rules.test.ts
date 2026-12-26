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
  "packages/demo/src/thing/live/ThingLive.ts": [
    'import { ulid } from "ulid"',
    'import { Effect } from "effect"',
    'import { DaemonCoreRpcs } from "@agent-os/protocol"',
    'import { BunServices } from "@effect/platform-bun"',
    'import { x } from "./x.ts"',
    'import { Thing } from "../Thing.ts"',
    'import { FakeThing } from "../testing/FakeThing.ts"',
    'import { Other } from "../../other/index.ts"',
    "export const ok = [ulid, Effect, DaemonCoreRpcs, BunServices, x, Thing, FakeThing, Other]",
  ].join("\n"),
  "packages/demo/src/thing/live/ThingKeychain.ts": [
    'import { ulid } from "ulid"',
    "export const ok = ulid",
  ].join("\n"),
  "packages/demo/src/thing/OldLive.ts": [
    'import { ulid } from "ulid"',
    "export const notLive = ulid",
  ].join("\n"),
  "packages/demo/src/thing/Deep.ts": [
    'import { Other } from "../other/Other.ts"',
    'import { OtherToo } from "../other/index.ts"',
    'import { ThingLive } from "./live/ThingLive.ts"',
    'import { Thing } from "./Thing.ts"',
    "export const all = [Other, OtherToo, ThingLive, Thing]",
  ].join("\n"),
  "packages/demo/src/thing/live/DeepLive.ts": [
    'import { OtherLive } from "../../other/live/OtherLive.ts"',
    "export const all = [OtherLive]",
  ].join("\n"),
  "packages/demo/src/thing/index.ts": [
    'export * from "./Thing.ts"',
    'export * from "./live/ThingLive.ts"',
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
  "packages/demo/src/state/live/ProjectStateStoreSqlite.ts": [
    "export const deleteProjectState = (id: string) => id",
  ].join("\n"),
  "packages/demo/src/project/live/ProjectRegistrySqlite.ts": [
    'import { deleteProjectState } from "../../state/index.ts"',
    'export const forget = deleteProjectState("p")',
  ].join("\n"),
  "packages/demo/src/thing/live/ForgetAlone.ts": [
    'import { deleteProjectState } from "../../state/index.ts"',
    'export const forget = deleteProjectState("p")',
  ].join("\n"),
  "packages/demo/src/thing/live/ForgetAlone.test.ts": [
    'import { deleteProjectState } from "../../state/index.ts"',
    'export const forget = deleteProjectState("p")',
  ].join("\n"),
  "packages/demo/src/Allowed.ts": [
    "// biome-ignore lint/style/noRestrictedGlobals: Effect has no PATH lookup",
    'export const a = Bun.which("git")',
  ].join("\n"),
  "packages/demo/src/thing/Clock.test.ts": [
    'import { Effect, TestClock } from "effect"',
    "export const t = TestClock",
    "export const x = Effect.runSync(Effect.void)",
  ].join("\n"),
  "packages/demo/src/thing/ExpectRejects.test.ts": [
    'import { expect } from "bun:test"',
    "await expect(Promise.reject(1)).rejects.toBe(1)",
    "await expect(Promise.resolve(1)).resolves.toBe(1)",
    "expect(await Promise.resolve(1)).toBe(1)",
  ].join("\n"),
  "packages/demo/src/thing/live/NoClock.test.ts": [
    'import { Effect } from "effect"',
    'import { readFile } from "node:fs/promises"',
    'import { Thing } from "../Thing.ts"',
    "export const x = [Effect.runSync(Effect.void), readFile, Thing]",
  ].join("\n"),
  "packages/demo/src/thing/live/fixtures/run.ts": [
    'import { Effect } from "effect"',
    'import { join } from "node:path"',
    "export const x = [Effect.runSync(Effect.void), join]",
  ].join("\n"),
  "apps/gui/src/features/alpha/api/near-imports.ts": [
    'import { a } from "./a.ts"',
    'import { b } from "../components/b.tsx"',
    'import { c } from "@/features/alpha/stores/c.ts"',
    'import { d } from "@/lib/d.ts"',
    'import { e } from "@/components/e.tsx"',
    "export const ok = [a, b, c, d, e]",
  ].join("\n"),
  "apps/gui/src/features/alpha/api/far-imports.ts": [
    'import { a } from "@/features/beta/api/a.ts"',
    'import { b } from "@/app/b.tsx"',
    'import { c } from "../../beta/api/c.ts"',
    "export const bad = [a, b, c]",
  ].join("\n"),
  "apps/gui/src/features/alpha/feature-root-file.ts": [
    'import { a } from "../beta/a.ts"',
    "export const bad = a",
  ].join("\n"),
  "apps/gui/src/lib/shared-imports.ts": [
    'import { a } from "@/features/alpha/api/a.ts"',
    'import { b } from "@/app/b.tsx"',
    "export const bad = [a, b]",
  ].join("\n"),
  "apps/gui/src/lib/CamelCaseName.ts": "export const badName = 1",
  "apps/gui/src/ui/good-part.tsx": [
    'import { Button } from "@ui-sdk/solid/button"',
    'import { cva } from "class-variance-authority"',
    'import { For } from "solid-js"',
    'import { a } from "@/assets/a.ts"',
    'import { b } from "./b.tsx"',
    "export const ok = [Button, cva, For, a, b]",
  ].join("\n"),
  "apps/gui/src/ui/part-that-knows-agent-os.tsx": [
    'import { a } from "@agent-os/domain"',
    'import { b } from "@/lib/b.ts"',
    'import { c } from "@/features/alpha/api/c.ts"',
    'import { Effect } from "effect"',
    "export const bad = [a, b, c, Effect]",
  ].join("\n"),
  "apps/gui/src/features/alpha/components/own-button.tsx": [
    'import { Button } from "@ui-sdk/solid/button"',
    'import { cva } from "class-variance-authority"',
    "export const bad = [Button, cva]",
  ].join("\n"),
  "apps/gui/src/features/alpha/components/native-controls.tsx": [
    "export const Bad = () => (",
    '  <form><input aria-label="Name" /><button type="submit">Save</button></form>',
    ")",
  ].join("\n"),
  "apps/gui/src/lib/shared-re-exports.ts": [
    'export { a } from "@/features/alpha/api/a.ts"',
    'export * from "@/app/b.tsx"',
    'import "@/features/alpha/api/c.ts"',
    'export const later = () => import("@/app/d.tsx")',
    'export * from "../../far/e.ts"',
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
  test("src: no node:* or Node built-ins, no third-party libs outside live/", () => {
    expect(rulesIn("BadImports.ts")).toEqual([
      "lint/style/noRestrictedImports",
      "lint/style/noRestrictedImports",
      "lint/style/noRestrictedImports",
      "lint/style/useNodejsImportProtocol",
    ])
  })

  test("live/ may import third-party libs; effect, @effect, @agent-os and relative are fine", () => {
    expect(rulesIn("ThingLive.ts")).toEqual([])
    expect(rulesIn("ThingKeychain.ts")).toEqual([])
  })

  test("a *Live.ts name outside live/ does not allow third-party libs", () => {
    expect(rulesIn("OldLive.ts")).toEqual(["lint/style/noRestrictedImports"])
  })

  test("features: other features only through index.ts; interface files never import live/", () => {
    expect(rulesIn("thing/Deep.ts")).toEqual(["plugin", "plugin"])
    expect(rulesIn("DeepLive.ts")).toEqual(["plugin"])
    expect(rulesIn("thing/index.ts")).toEqual([])
  })

  test("gui: near imports are relative or @/ in the same feature or shared code", () => {
    expect(rulesIn("near-imports.ts")).toEqual([])
  })

  test("gui: no other feature, no app/ from a feature, no import more than one folder up", () => {
    expect(rulesIn("far-imports.ts")).toEqual(["plugin", "plugin", "plugin"])
    expect(rulesIn("feature-root-file.ts")).toEqual(["plugin"])
  })

  test("gui: shared code imports or re-exports no feature and no app/", () => {
    expect(rulesIn("shared-imports.ts")).toEqual(["plugin", "plugin"])
    expect(rulesIn("shared-re-exports.ts")).toEqual([
      "plugin",
      "plugin",
      "plugin",
      "plugin",
      "plugin",
    ])
  })

  test("gui: the design system uses only ui-sdk, cva, Solid, assets and its own files", () => {
    expect(rulesIn("good-part.tsx")).toEqual([])
    const restrictedImport = "lint/style/noRestrictedImports"
    expect(rulesIn("part-that-knows-agent-os.tsx")).toEqual([
      restrictedImport,
      restrictedImport,
      restrictedImport,
      restrictedImport,
    ])
  })

  test("gui: only the design system uses ui-sdk and cva", () => {
    expect(rulesIn("own-button.tsx")).toEqual([
      "lint/style/noRestrictedImports",
      "lint/style/noRestrictedImports",
    ])
  })

  test("gui: a screen uses no native button or input", () => {
    expect(rulesIn("native-controls.tsx")).toEqual([
      "lint/correctness/noRestrictedElements",
      "lint/correctness/noRestrictedElements",
    ])
  })

  test("gui: file names are kebab-case", () => {
    expect(rulesIn("CamelCaseName.ts")).toEqual(["lint/style/useFilenamingConvention"])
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

  test("only ProjectRegistrySqlite deletes a project's Core state (deleteProjectState)", () => {
    expect(rulesIn("state/live/ProjectStateStoreSqlite.ts")).toEqual([])
    expect(rulesIn("project/live/ProjectRegistrySqlite.ts")).toEqual([])
    expect(rulesIn("ForgetAlone.ts")).toEqual(["plugin", "plugin"])
    expect(rulesIn("ForgetAlone.test.ts")).toEqual(["plugin", "plugin"])
  })

  test("a biome-ignore with a reason allows one use", () => {
    expect(rulesIn("Allowed.ts")).toEqual([])
  })

  test("tests: no Effect.runSync in a file that uses TestClock", () => {
    expect(rulesIn("Clock.test.ts")).toEqual(["plugin"])
  })

  test("tests: no expect(promise).rejects or .resolves", () => {
    expect(rulesIn("ExpectRejects.test.ts")).toEqual(["plugin", "plugin"])
  })

  test("tests and fixtures are out of scope for the src rules", () => {
    expect(rulesIn("NoClock.test.ts")).toEqual([])
    expect(rulesIn("fixtures/run.ts")).toEqual([])
  })
})

/**
 * Modules approved to write to disk (each checks the DeviceGuard first) and the two modules
 * that may read $HOME. A new exception needs a change to this list, so review sees it.
 */
const APPROVED: Record<string, ReadonlyArray<string>> = {
  "lint/plugin/fs-write-via-guard": [
    "packages/daemon/src/agent/live/AgentAdaptersBun.ts",
    "packages/daemon/src/agent/live/RunLogFile.ts",
    "packages/daemon/src/device/live/DeviceGuardLive.ts",
    "packages/daemon/src/device/live/SetupDaemonFolderLive.ts",
    "packages/daemon/src/execution/live/TaskWorktreesLive.ts",
    "packages/daemon/src/forge/live/ForgeConnectionStoreSqlite.ts",
    "packages/daemon/src/forge/live/GiteaLocalForgeContainerLive.ts",
    "packages/daemon/src/git/live/GitCli.ts",
    "packages/daemon/src/gui/live/BrowserOpenerSystemCommand.ts",
    "packages/daemon/src/lifecycle/live/DaemonProcessLive.ts",
    "packages/daemon/src/lifecycle/live/LifecycleLive.ts",
    "packages/daemon/src/log/live/DaemonLogFile.ts",
    "packages/daemon/src/secrets/live/SecretStoreFile.ts",
    "packages/daemon/src/setup/live/DockerDesktopLive.ts",
    "packages/daemon/src/state/live/StateDatabaseSqlite.ts",
  ],
  "lint/plugin/forget-via-project-registry": [],
  "lint/plugin/no-real-home": [
    "packages/daemon/src/device/live/DeviceGuardLive.ts",
    "packages/daemon/src/device/live/HomeLive.ts",
  ],
}

describe("approved exceptions", () => {
  const sources = Array.from(
    new Bun.Glob("{packages,apps}/*/src/**/*.ts").scanSync({ cwd: ROOT }),
  ).filter((path) => !path.endsWith(".test.ts") && !path.includes("/fixtures/"))

  for (const [rule, approved] of Object.entries(APPROVED)) {
    test(`only approved modules suppress ${rule}`, async () => {
      const found: Array<string> = []
      for (const path of sources) {
        if ((await Bun.file(join(ROOT, path)).text()).includes(rule)) found.push(path)
      }
      expect(found.sort()).toEqual([...approved].sort())
    })
  }

  test("every approved module is a live Layer", () => {
    for (const path of Object.values(APPROVED).flat()) expect(path).toContain("/live/")
  })
})
