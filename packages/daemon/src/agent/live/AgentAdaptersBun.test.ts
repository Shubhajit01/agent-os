import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AgentName } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer } from "effect"
import { DeviceGuard, DeviceGuardLive, HomeAt } from "../../device/index.ts"
import { AgentAdapters } from "../AgentAdapters.ts"
import { makeAgentAdaptersBun } from "./AgentAdaptersBun.ts"

let parent: string
let home: string
let fakeAdapterPackage: string

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), "agent-os-adapters-"))
  home = join(parent, "home")
  fakeAdapterPackage = join(parent, "fake-claude-agent-acp")
  await mkdir(join(fakeAdapterPackage, "dist"), { recursive: true })
  await writeFile(
    join(fakeAdapterPackage, "package.json"),
    JSON.stringify({
      name: "@agentclientprotocol/claude-agent-acp",
      version: "0.0.1",
      bin: { "claude-agent-acp": "dist/index.js" },
    }),
  )
  await writeFile(
    join(fakeAdapterPackage, "dist", "index.js"),
    'console.log("fake adapter", process.argv.slice(2).join(" "), "BUN_BE_BUN=" + (process.env.BUN_BE_BUN ?? "unset"))\n',
  )
})

afterAll(() => rm(parent, { recursive: true, force: true }))

const withAdapters = <A, E>(use: (adapters: AgentAdapters["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup({ via: "flag", at: yield* DateTime.now, adoptExisting: false })
      return yield* Effect.flatMap(AgentAdapters, use).pipe(
        Effect.provide(makeAgentAdaptersBun({ packageSpecOf: () => `file:${fakeAdapterPackage}` })),
      )
    }).pipe(
      Effect.provide(
        Layer.provideMerge(DeviceGuardLive, HomeAt(home)).pipe(
          Layer.provideMerge(BunServices.layer),
        ),
      ),
    ),
  )

describe("AgentAdaptersBun", () => {
  test("installs a preset's adapter in the home folder, with a start script that runs it", async () => {
    const claude = AgentName.make("claude")
    const result = await withAdapters((adapters) =>
      Effect.gen(function* () {
        const before = yield* adapters.needsInstall(claude)
        yield* adapters.install(claude)
        const after = yield* adapters.needsInstall(claude)
        return { before, after, commandSearchPath: adapters.commandSearchPath }
      }),
    )
    expect(result).toMatchObject({ before: true, after: false })
    expect(result.commandSearchPath.startsWith(`${join(home, "tools", "bin")}:`)).toBe(true)
    const startScript = join(home, "tools", "bin", "claude-agent-acp")
    expect((await stat(startScript)).mode & 0o777).toBe(0o700)
    expect(await readFile(startScript, "utf8")).toContain("BUN_BE_BUN=1 exec")
    const run = Bun.spawnSync([startScript, "--acp"])
    expect(run.stdout.toString().trim()).toBe("fake adapter --acp BUN_BE_BUN=unset")
  })

  test("a name with no preset package has nothing to install", async () => {
    const mine = AgentName.make("mine")
    const result = await withAdapters((adapters) =>
      Effect.all({
        needs: adapters.needsInstall(mine),
        install: Effect.flip(adapters.install(mine)),
      }),
    )
    expect(result.needs).toBe(false)
    expect(result.install._tag).toBe("NoAdapterToInstall")
  })
})
