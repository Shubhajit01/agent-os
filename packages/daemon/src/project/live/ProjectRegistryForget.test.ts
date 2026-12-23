import { describe, expect, test } from "bun:test"
import type {
  DeviceId,
  DiscussionId,
  ProjectId,
  RepoPath,
  RequirementId,
  RequirementText,
  RequirementVersion,
  TaskId,
} from "@agent-os/domain"
import { BunServices } from "@effect/platform-bun"
import { DateTime, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { DeviceIdentity } from "../../device/index.ts"
import {
  makeStateDatabaseForTests,
  ProjectStateStore,
  ProjectStateStoreSqlite,
} from "../../state/index.ts"
import { ProjectRegistry } from "../ProjectRegistry.ts"
import { ProjectRegistrySqlite } from "./ProjectRegistrySqlite.ts"

const ulid = (n: number) => `01JF${"0".repeat(21)}${n}`
const P = `prj_${ulid(1)}` as ProjectId
const Q = `prj_${ulid(2)}` as ProjectId
const R = `req_${ulid(1)}` as RequirementId
const T = (n: number) => `tsk_${ulid(n)}` as TaskId
const D = `dsc_${ulid(1)}` as DiscussionId
const DEVICE = `dmn_${ulid(9)}` as DeviceId
const spec = {
  title: "Do it",
  instructions: "",
  acceptanceCriteria: [],
  provides: [],
  needs: [],
  uses: [],
  alters: [],
  writes: ["README.md" as RepoPath],
}

/** `ProjectRegistrySqlite` and `ProjectStateStoreSqlite` (to seed rows) on one in-memory state database. */
const run = <A, E>(
  body: Effect.Effect<A, E, ProjectRegistry | ProjectStateStore | SqlClient.SqlClient>,
) =>
  Effect.runPromise(
    body.pipe(
      Effect.provide(
        Layer.mergeAll(ProjectRegistrySqlite, ProjectStateStoreSqlite).pipe(
          Layer.provide(
            Layer.succeed(DeviceIdentity, {
              deviceId: DEVICE,
              name: "test",
              createdAt: new Date(0),
            }),
          ),
          Layer.provideMerge(makeStateDatabaseForTests()),
          Layer.provide(BunServices.layer),
        ),
      ),
    ),
  )

/** Two projects. Each: a record, a requirement, two tasks with an edge, a discussion. */
const seed = Effect.gen(function* () {
  const records = yield* ProjectRegistry
  const state = yield* ProjectStateStore
  for (const id of [P, Q]) {
    yield* records.save({
      id,
      repo: `/work/${id}`,
      name: id,
      createdAt: DateTime.makeUnsafe("2026-12-16T00:00:00Z"),
      forge: { provider: "gitea", url: "http://forge", owner: "me", name: id, branch: "main" },
    })
    const apply = (change: Parameters<typeof state.applyChange>[1]) =>
      state.applyChange(id, change, { kind: "daemon", id: DEVICE })
    yield* apply({
      type: "requirement.created",
      payload: { requirement: R, text: "Login" as RequirementText },
    })
    yield* apply({
      type: "requirement.shaped",
      payload: {
        requirement: R,
        structured: { goal: "g", acceptanceCriteria: [], constraints: [], outOfScope: [] },
      },
    })
    yield* apply({ type: "requirement.locked", payload: { requirement: R } })
    for (const n of [1, 2]) {
      yield* apply({
        type: "task.planned",
        payload: { task: T(n), requirement: R, version: 1 as RequirementVersion, spec },
      })
    }
    yield* apply({ type: "task.edge.added", payload: { from: T(2), to: T(1) } })
    yield* apply({
      type: "discussion.opened",
      payload: { discussion: D, requirement: R, question: "Which?", blocks: [T(1)] },
    })
  }
})

/** The rows each project has in each table. */
const counts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const of = (id: ProjectId) =>
    Effect.gen(function* () {
      const n = (table: string, column = "project_id") =>
        Effect.map(
          sql<{ n: number }>`SELECT count(*) AS n FROM ${sql(table)} WHERE ${sql(column)} = ${id}`,
          (rows) => rows[0]?.n,
        )
      return {
        projects: yield* n("projects", "id"),
        requirements: yield* n("requirements"),
        tasks: yield* n("tasks"),
        edges: yield* n("edges"),
        discussions: yield* n("discussions"),
        history: yield* n("history"),
      }
    })
  return { [P]: yield* of(P), [Q]: yield* of(Q) }
})

const full = { projects: 1, requirements: 1, tasks: 2, edges: 1, discussions: 1, history: 7 }
const none = { projects: 0, requirements: 0, tasks: 0, edges: 0, discussions: 0, history: 0 }

describe("ProjectRegistrySqlite.forget: the record and its Core state, one transaction", () => {
  test("deletes every row of the project, nothing of another; history stays append-only", async () => {
    const result = await run(
      Effect.gen(function* () {
        yield* seed
        yield* (yield* ProjectRegistry).forget(P)
        const sql = yield* SqlClient.SqlClient
        const gate = yield* sql<{ n: number }>`SELECT count(*) AS n FROM forgetting`
        const append = yield* Effect.flip(sql`DELETE FROM history`)
        return { counts: yield* counts, gate: gate[0]?.n, append: JSON.stringify(append) }
      }),
    )
    expect(result.counts).toEqual({ [P]: none, [Q]: full })
    expect(result.gate).toBe(0)
    expect(result.append).toContain("SQLITE_CONSTRAINT_TRIGGER")
  })

  test("a failure in the last delete rolls back all of it", async () => {
    const result = await run(
      Effect.gen(function* () {
        yield* seed
        const sql = yield* SqlClient.SqlClient
        // The requirements rows go last: fail there, after every other delete ran.
        yield* sql`CREATE TRIGGER fail_forget BEFORE DELETE ON requirements
          BEGIN SELECT RAISE(ABORT, 'disk full'); END`
        const error = yield* Effect.flip((yield* ProjectRegistry).forget(P))
        return { error, counts: yield* counts }
      }),
    )
    expect(result.error).toMatchObject({ _tag: "StateError" })
    expect(result.counts).toEqual({ [P]: full, [Q]: full })
  })

  test("an unknown ID: ProjectNotFound, and nothing is deleted", async () => {
    const unknown = `prj_${ulid(3)}` as ProjectId
    const result = await run(
      Effect.gen(function* () {
        yield* seed
        const error = yield* Effect.flip((yield* ProjectRegistry).forget(unknown))
        return { error, counts: yield* counts }
      }),
    )
    expect(result.error).toMatchObject({ _tag: "ProjectNotFound", project: unknown })
    expect(result.counts).toEqual({ [P]: full, [Q]: full })
  })
})
