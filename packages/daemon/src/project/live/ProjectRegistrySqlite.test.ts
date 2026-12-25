import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ProjectId } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { makeStateDatabaseForTests } from "../../state/index.ts"
import { type ProjectRecord, ProjectRegistry } from "../ProjectRegistry.ts"
import { ProjectRegistrySqlite } from "./ProjectRegistrySqlite.ts"

let base: string
beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "agent-os-project-store-")))
})
afterEach(() => rm(base, { recursive: true, force: true }))

const id = (n: number) => `prj_01JF${"0".repeat(21)}${n}` as ProjectId

const record = (n: number, pushed = false): ProjectRecord => ({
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

/** The store on an in-memory state database. */
const run = <A, E>(
  f: (store: ProjectRegistry["Service"], sql: SqlClient.SqlClient) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      return yield* f(yield* ProjectRegistry, yield* SqlClient.SqlClient)
    }).pipe(
      Effect.provide(
        ProjectRegistrySqlite.pipe(
          Layer.provideMerge(makeStateDatabaseForTests()),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

const newRepo = async (name: string) => {
  const repo = join(base, name)
  await mkdir(join(repo, ".git", "info"), { recursive: true })
  return repo
}

describe("ProjectRegistrySqlite", () => {
  test("save inserts the row, a second save replaces it, nothing in the repo", async () => {
    const repo = await newRepo("app1")
    const result = await run((store, sql) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        yield* store.save(record(1, true))
        const rows = yield* sql`SELECT id, repo, forge FROM projects`
        return { listed: yield* store.list, rows }
      }),
    )
    expect(result.listed).toEqual([{ _tag: "Ok", record: record(1, true) }])
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({ id: id(1), repo })
    expect(JSON.parse(String(result.rows[0]?.forge))).toMatchObject({ branch: "main" })
    expect(await readdir(repo)).toEqual([".git"])
  })

  test("save: a second project on the same repo is refused", async () => {
    await newRepo("app1")
    const result = await run((store) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        const error = yield* Effect.flip(store.save({ ...record(2), repo: record(1).repo }))
        return { error, listed: yield* store.list }
      }),
    )
    expect(result.error._tag).toBe("StateError")
    expect(result.listed).toEqual([{ _tag: "Ok", record: record(1) }])
  })

  test("list: a broken row is StateError", async () => {
    const result = await run((store, sql) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        yield* sql`UPDATE projects SET forge = '{ not json'`
        return yield* Effect.flip(store.list)
      }),
    )
    expect(result._tag).toBe("StateError")
  })

  test("list: oldest ID first; a moved repo is Missing", async () => {
    await newRepo("app1")
    const b = await newRepo("app2")
    const listed = await run((store) =>
      Effect.gen(function* () {
        yield* store.save(record(2))
        yield* store.save(record(1))
        yield* Effect.promise(() => rm(b, { recursive: true }))
        return yield* store.list
      }),
    )
    expect(listed).toEqual([
      { _tag: "Ok", record: record(1) },
      { _tag: "Missing", record: record(2) },
    ])
  })

  test("forget removes the row; a second forget is ProjectNotFound", async () => {
    await newRepo("app1")
    const [again, listed] = await run((store) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        yield* store.forget(id(1))
        return [yield* Effect.flip(store.forget(id(1))), yield* store.list] as const
      }),
    )
    expect(again).toMatchObject({ _tag: "ProjectNotFound", project: id(1) })
    expect(listed).toEqual([])
  })

  test("list: empty when there is no project", async () => {
    expect(await run((store) => store.list)).toEqual([])
  })

  test("setAppearance: list shows it, a later save keeps it; an unknown project is ProjectNotFound", async () => {
    await newRepo("app1")
    const appearance = { icon: "rocket-2", color: "teal" } as const
    const result = await run((store) =>
      Effect.gen(function* () {
        yield* store.save(record(1))
        yield* store.setAppearance(id(1), appearance)
        yield* store.save(record(1, true))
        const unknown = yield* Effect.flip(store.setAppearance(id(2), appearance))
        return { listed: yield* store.list, unknown }
      }),
    )
    expect(result.listed).toEqual([{ _tag: "Ok", record: { ...record(1, true), appearance } }])
    expect(result.unknown).toMatchObject({ _tag: "ProjectNotFound", project: id(2) })
  })
})
