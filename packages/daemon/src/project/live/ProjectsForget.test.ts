import { describe, expect, test } from "bun:test"
import type { DeviceId, ProjectId, RequirementId, RequirementText } from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Exit, Layer } from "effect"
import { DeviceIdentity } from "../../device/index.ts"
import { ForgeApi, ForgeConnectionStore } from "../../forge/index.ts"
import { Git } from "../../git/index.ts"
import { IdGeneratorSeeded } from "../../ids/index.ts"
import { makeStateDatabaseForTests, Store, StoreSqlite } from "../../state/index.ts"
import { ProjectStoreError } from "../Errors.ts"
import { ProjectStore } from "../ProjectStore.ts"
import { Projects } from "../Projects.ts"
import { ProjectStoreSqlite } from "./ProjectStoreSqlite.ts"
import { ProjectsLive } from "./ProjectsLive.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const Q = `prj_${ulid(2)}` as ProjectId
const R = `req_${ulid(1)}` as RequirementId
const DEVICE = `dmn_${ulid(9)}` as DeviceId

/** `ProjectStoreSqlite`, but `delete` fails after its DELETE ran (a crash in the middle). */
const failingDelete = Layer.effect(
  ProjectStore,
  Effect.gen(function* () {
    const real = yield* ProjectStore
    return ProjectStore.of({
      ...real,
      delete: (id) =>
        Effect.andThen(real.delete(id), Effect.fail(new ProjectStoreError({ reason: "disk" }))),
    })
  }),
).pipe(Layer.provide(ProjectStoreSqlite))

/**
 * `ProjectsLive` on one in-memory state database: the real `projects` table and the real Core
 * state tables. Git and the forge are not used by forget.
 */
const layerWith = (projectStore: typeof ProjectStoreSqlite) =>
  ProjectsLive.pipe(
    Layer.provideMerge(projectStore),
    Layer.provideMerge(StoreSqlite),
    Layer.provide([
      Layer.mock(Git)({}),
      Layer.mock(ForgeApi)({ provider: "gitea" }),
      Layer.mock(ForgeConnectionStore)({}),
      IdGeneratorSeeded(1),
      Layer.succeed(DeviceIdentity, { deviceId: DEVICE, name: "test", createdAt: new Date(0) }),
    ]),
    Layer.provideMerge(makeStateDatabaseForTests()),
    Layer.provide(BunServices.layer),
  )

/** Two projects, each with a record and a requirement (one row plus one history row). */
const seed = Effect.gen(function* () {
  const records = yield* ProjectStore
  const state = yield* Store
  for (const id of [P, Q]) {
    yield* records.save({
      id,
      repo: `/work/${id}`,
      name: id,
      createdAt: DateTime.makeUnsafe("2026-12-16T00:00:00Z"),
      forge: { provider: "gitea", url: "http://forge", owner: "me", name: id, branch: "main" },
    })
    yield* state.apply(
      id,
      {
        type: "requirement.created",
        payload: { requirement: R, text: "Login" as RequirementText },
      },
      { kind: "daemon", id: DEVICE },
    )
  }
})

/** What each project still has: its record, requirements and history rows. */
const left = Effect.gen(function* () {
  const records = (yield* (yield* ProjectStore).list).map((l) => l.record.id)
  const state = yield* Store
  const of = (id: ProjectId) =>
    Effect.all({
      record: Effect.succeed(records.includes(id)),
      requirements: Effect.map(state.requirements(id), (rs) => rs.length),
      history: Effect.map(state.history(id, R), (hs) => hs.length),
    })
  return { [P]: yield* of(P), [Q]: yield* of(Q) }
})

const run = <A, E>(
  projectStore: typeof ProjectStoreSqlite,
  body: Effect.Effect<A, E, Projects | ProjectStore | Store>,
) => Effect.runPromise(Effect.exit(body).pipe(Effect.provide(layerWith(projectStore))))

describe("ProjectsLive.forget on SQLite (flow 3c)", () => {
  test("deletes the record and all Core state rows of the project, nothing of another", async () => {
    const exit = await run(
      ProjectStoreSqlite,
      Effect.gen(function* () {
        yield* seed
        yield* (yield* Projects).forget(P)
        return yield* left
      }),
    )
    expect(exit).toEqual(
      Exit.succeed({
        [P]: { record: false, requirements: 0, history: 0 },
        [Q]: { record: true, requirements: 1, history: 1 },
      }),
    )
  })

  test("one transaction: a failure after the deletes keeps the record and every row", async () => {
    const exit = await run(
      failingDelete,
      Effect.gen(function* () {
        yield* seed
        const forgot = yield* Effect.exit((yield* Projects).forget(P))
        return { forgot: Exit.isFailure(forgot), left: yield* left }
      }),
    )
    expect(exit).toEqual(
      Exit.succeed({
        forgot: true,
        left: {
          [P]: { record: true, requirements: 1, history: 1 },
          [Q]: { record: true, requirements: 1, history: 1 },
        },
      }),
    )
  })
})
