import { ProjectNotFound } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { column, json, row } from "../../sql/index.ts"
import { deleteProjectState } from "../../state/index.ts"
import { ProjectStoreError } from "../Errors.ts"
import {
  type ListedProject,
  ProjectForgeLink,
  ProjectRecord,
  ProjectStore,
} from "../ProjectStore.ts"

/** The `projects` table: one row per project on this device; `repo` is unique. */
export const ProjectRow = row({ ...ProjectRecord.fields, forge: json(ProjectForgeLink) })

/** `SET` of the upsert: every column but the key, from the row schema. */
const UPDATE_ALL = Object.keys(ProjectRow.from.fields)
  .filter((k) => k !== "id")
  .map((k) => `${column(k)} = excluded.${column(k)}`)
  .join(", ")

const storeError = (e: unknown) =>
  new ProjectStoreError({
    reason:
      typeof e === "object" && e !== null && "message" in e && typeof e.message === "string"
        ? e.message
        : String(e),
  })

/**
 * `ProjectStore` on the `projects` table of the state database. Nothing in the repo clone.
 * - `save`: insert, or update the row with the same ID. Another project on the same repo is
 *   refused (`ProjectStoreError`).
 * - `forget`: one transaction: deletes the row (none: `ProjectNotFound`), then the project's
 *   Core state rows (`deleteProjectState`).
 * - `list`: all rows, oldest ID first. A record whose repo folder is gone is `Missing`.
 * Needs `SqlClient` (`StateDatabaseSqlite`) and `FileSystem` (the repo check).
 */
export const ProjectStoreSqlite = Layer.effect(
  ProjectStore,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const fs = yield* FileSystem.FileSystem
    const save = SqlSchema.void({
      Request: ProjectRow,
      execute: (r) =>
        sql`INSERT INTO projects ${sql.insert(r)} ON CONFLICT (id) DO UPDATE SET ${sql.literal(UPDATE_ALL)}`,
    })
    const all = SqlSchema.findAll({
      Request: Schema.Void,
      Result: ProjectRow,
      execute: () => sql`SELECT * FROM projects ORDER BY id`,
    })

    return ProjectStore.of({
      save: (record) => save(record).pipe(Effect.mapError(storeError)),

      forget: (id) =>
        sql
          .withTransaction(
            Effect.gen(function* () {
              const rows = yield* sql`DELETE FROM projects WHERE id = ${id} RETURNING id`
              if (rows.length === 0) return yield* new ProjectNotFound({ project: id })
              yield* deleteProjectState(id)
            }),
          )
          .pipe(Effect.provideService(SqlClient.SqlClient, sql))
          .pipe(Effect.mapError((e) => (e instanceof ProjectNotFound ? e : storeError(e)))),

      list: Effect.gen(function* () {
        const records = yield* all(undefined).pipe(Effect.mapError(storeError))
        return yield* Effect.forEach(records, (record) =>
          Effect.gen(function* () {
            const there = yield* fs.exists(record.repo).pipe(Effect.orElseSucceed(() => false))
            const listed: ListedProject = { _tag: there ? "Ok" : "Missing", record }
            return listed
          }),
        )
      }),
    })
  }),
)
