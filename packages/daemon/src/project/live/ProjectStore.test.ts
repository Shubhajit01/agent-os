import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ProjectId } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, DateTime, Effect, Layer, Option, Schema } from "effect"
import { Consent, DeviceGuard, DeviceGuardLive, HomeAt } from "../../device/index.ts"
import { type ProjectRecord, ProjectStore } from "../ProjectStore.ts"
import { ProjectStoreLive } from "./ProjectStoreLive.ts"

let base: string
let home: string
beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "agent-os-project-store-")))
  home = join(base, "home")
})
afterEach(() => rm(base, { recursive: true, force: true }))

const id = (n: number) => `prj_01JF${"0".repeat(21)}${n}` as ProjectId

const record = (n: number, pushed = false): ProjectRecord => ({
  v: 1,
  id: id(n),
  name: `app${n}`,
  createdAt: DateTime.makeUnsafe("2026-12-14T00:00:00Z"),
  forge: {
    provider: "gitea",
    url: "http://127.0.0.1:3330",
    owner: "agent-os",
    name: `app${n}`,
    branch: "main",
    ...(pushed
      ? {
          webUrl: "http://127.0.0.1:3330/agent-os/app",
          pushedAt: DateTime.makeUnsafe("2026-12-14T00:01:00Z"),
        }
      : {}),
  },
})

const guardLayer = DeviceGuardLive.pipe(
  Layer.provide(
    ConfigProvider.layer(ConfigProvider.fromEnv({ env: { NODE_ENV: "test", HOME: "/nowhere" } })),
  ),
)

/** Real DeviceGuard and Home in a temp folder, set up with consent. */
const run = <A, E>(
  f: (store: ProjectStore["Service"], guard: DeviceGuard["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const guard = yield* DeviceGuard
      yield* guard.setup(
        Schema.decodeUnknownSync(Consent)({
          via: "flag",
          at: new Date().toISOString(),
          adoptExisting: false,
        }),
      )
      return yield* f(yield* ProjectStore, guard)
    }).pipe(
      Effect.provide(
        ProjectStoreLive.pipe(Layer.provideMerge(guardLayer), Layer.provideMerge(HomeAt(home))),
      ),
      Effect.provide(BunServices.layer),
    ),
  )

const newRepo = async (name: string) => {
  const repo = join(base, name)
  await mkdir(join(repo, ".git", "info"), { recursive: true })
  return repo
}

describe("ProjectStoreLive", () => {
  test("save through the link, read from the repo, mode 0600, no temp file left", async () => {
    const repo = await newRepo("repo1")
    const read = await run((store, guard) =>
      Effect.gen(function* () {
        yield* guard.linkProject({ project: id(1), repo })
        yield* store.save(record(1))
        yield* store.save(record(1, true))
        return yield* store.readFromRepo(repo)
      }),
    )
    expect(read).toEqual(Option.some(record(1, true)))
    const file = join(repo, ".agent-os", "project.json")
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(file, "utf8")).id).toBe(id(1))
    expect(await readdir(join(repo, ".agent-os"))).toEqual(["project.json"])
  })

  test("readFromRepo: None for a repo that was never initialized", async () => {
    const repo = await newRepo("fresh")
    expect(await run((store) => store.readFromRepo(repo))).toEqual(Option.none())
  })

  test("readFromRepo: a broken file is ProjectStoreError", async () => {
    const repo = await newRepo("broken")
    await mkdir(join(repo, ".agent-os"))
    await writeFile(join(repo, ".agent-os", "project.json"), "{ not json")
    const result = await run((store) => Effect.flip(store.readFromRepo(repo)))
    expect(result._tag).toBe("ProjectStoreError")
  })

  test("save: refused when the project is not linked (the guard says no)", async () => {
    const result = await run((store) => Effect.flip(store.save(record(2))))
    expect(result._tag).toBe("ProjectStoreError")
  })

  test("list: ok projects, a moved repo is Missing, other entries skipped", async () => {
    const a = await newRepo("a")
    const b = await newRepo("b")
    const listed = await run((store, guard) =>
      Effect.gen(function* () {
        yield* guard.linkProject({ project: id(1), repo: a })
        yield* store.save(record(1))
        yield* guard.linkProject({ project: id(2), repo: b })
        yield* store.save(record(2))
        yield* Effect.promise(() => rm(b, { recursive: true }))
        yield* Effect.promise(() => writeFile(join(home, "projects", "notes.txt"), "x"))
        return yield* store.list
      }),
    )
    expect(listed).toEqual([
      { _tag: "Ok", repo: a, record: record(1) },
      { _tag: "Missing", id: id(2), target: join(b, ".agent-os") },
    ])
  })

  test("list: empty when there is no projects folder", async () => {
    expect(await run((store) => store.list)).toEqual([])
  })
})
