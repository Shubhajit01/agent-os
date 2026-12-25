import { ProjectAppearance, ProjectNotFound } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { column, json, nullable, row } from "../../sql/index.ts"
import { deleteProjectState, stateError } from "../../state/index.ts"
import {
  type ListedProject,
  ProjectForgeLink,
  ProjectRecord,
  ProjectRegistry,
} from "../ProjectRegistry.ts"

/** The `projects` table: one row per project on this device; `repo` is unique. */
export const ProjectRow = row({
  ...ProjectRecord.fields,
  forge: json(ProjectForgeLink),
  appearance: nullable(json(ProjectAppearance)),
})

/**
 * `SET` of the upsert: every column but the key and the appearance, from the row schema. Only
 * `setAppearance` changes the appearance, so a later `save` (init again, a moved repo) keeps it.
 */
const UPDATE_ALL = Object.keys(ProjectRow.from.fields)
  .filter((k) => k !== "id" && k !== "appearance")
  .map((k) => `${column(k)} = excluded.${column(k)}`)
  .join(", ")

/**
 * `ProjectRegistry` on the `projects` table of the state database. Nothing in the repo clone.
 * - `save`: insert, or update the row with the same ID. Another project on the same repo is
 *   refused (`StateError`).
 * - `forget`: one transaction: deletes the row (none: `ProjectNotFound`), then the project's
 *   Core state rows (`deleteProjectState`).
 * - `setAppearance`: updates the `appearance` column (JSON) of the row; none: `ProjectNotFound`.
 * - `list`: all rows, oldest ID first. A record whose repo folder is gone is `Missing`.
 * Needs `SqlClient` (`StateDatabaseSqlite`) and `FileSystem` (the repo check).
 */
export const ProjectRegistrySqlite = Layer.effect(
  ProjectRegistry,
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

    const updateAppearance = SqlSchema.findAll({
      Request: Schema.Struct({ id: Schema.String, appearance: json(ProjectAppearance) }),
      Result: Schema.Struct({ id: Schema.String }),
      execute: (r) =>
        sql`UPDATE projects SET appearance = ${r.appearance} WHERE id = ${r.id} RETURNING id`,
    })

    return ProjectRegistry.of({
      save: (record) => save(record).pipe(Effect.mapError(stateError)),

      forget: (id) =>
        Effect.gen(function* () {
          const rows = yield* sql`DELETE FROM projects WHERE id = ${id} RETURNING id`
          if (rows.length === 0) return yield* new ProjectNotFound({ project: id })
          yield* deleteProjectState(id)
        }).pipe(
          sql.withTransaction,
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.mapError((e) => (e instanceof ProjectNotFound ? e : stateError(e))),
        ),

      setAppearance: (id, appearance) =>
        Effect.gen(function* () {
          const updated = yield* updateAppearance({ id, appearance }).pipe(
            Effect.mapError(stateError),
          )
          if (updated.length === 0) return yield* new ProjectNotFound({ project: id })
        }),

      list: Effect.gen(function* () {
        const records = yield* all(undefined).pipe(Effect.mapError(stateError))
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
