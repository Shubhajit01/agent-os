import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ProjectId } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, DateTime, Effect, Layer, Schema } from "effect"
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
  repo: join(base, `app${n}`),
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
const run = <A, E>(f: (store: ProjectStore["Service"]) => Effect.Effect<A, E>) =>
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
      return yield* f(yield* ProjectStore)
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
  test("save writes ~/.agent-os/projects/<id>.json, mode 0600, no temp file, nothing in the repo", async () => {
    const repo = await newRepo("app1")
    const listed = await run((store) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        yield* store.save(record(1, true))
        return yield* store.list
      }),
    )
    expect(listed).toEqual([{ _tag: "Ok", record: record(1, true) }])
    const file = join(home, "projects", `${id(1)}.json`)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(file, "utf8")).repo).toBe(repo)
    expect(await readdir(join(home, "projects"))).toEqual([`${id(1)}.json`])
    expect(await readdir(repo)).toEqual([".git"])
  })

  test("list: a broken record file is ProjectStoreError", async () => {
    const result = await run((store) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        yield* Effect.promise(() =>
          writeFile(join(home, "projects", `${id(1)}.json`), "{ not json"),
        )
        return yield* Effect.flip(store.list)
      }),
    )
    expect(result._tag).toBe("ProjectStoreError")
  })

  test("list: ok projects, a moved repo is Missing, other entries skipped", async () => {
    await newRepo("app1")
    const b = await newRepo("app2")
    const listed = await run((store) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        yield* store.save(record(2))
        yield* Effect.promise(() => rm(b, { recursive: true }))
        yield* Effect.promise(() => writeFile(join(home, "projects", "notes.txt"), "x"))
        yield* Effect.promise(() => mkdir(join(home, "projects", id(3))))
        return yield* store.list
      }),
    )
    expect(listed).toEqual([
      { _tag: "Ok", record: record(1) },
      { _tag: "Missing", record: record(2) },
    ])
  })

  test("delete removes the record file; a second delete is fine", async () => {
    await newRepo("app1")
    const listed = await run((store) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        yield* store.delete(id(1))
        yield* store.delete(id(1))
        return yield* store.list
      }),
    )
    expect(listed).toEqual([])
  })

  test("list: empty when there is no projects folder", async () => {
    expect(await run((store) => store.list)).toEqual([])
  })
})
