import { ProjectCommand, type ProjectId, ProjectNotFound } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { row } from "../../sql/index.ts"
import { stateError } from "../../state/index.ts"
import { AppRunCommands } from "../AppRunCommands.ts"
import { ProjectRegistry } from "../ProjectRegistry.ts"
import { findAppRunCommandInFolder } from "./findAppRunCommandInFolder.ts"

/** The `app_run_commands` table: the command of each project whose user confirmed one. */
export const AppRunCommandRow = row({
  project: Schema.String,
  command: ProjectCommand,
})

/**
 * `AppRunCommands` on the `app_run_commands` table of the state database. A command that is not
 * confirmed yet is read from the user's folder each time, and not saved.
 * Needs `SqlClient` (`StateDatabaseSqlite`), `ProjectRegistry`, `FileSystem` and `Path`.
 */
export const AppRunCommandsSqlite = Layer.effect(
  AppRunCommands,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const registry = yield* ProjectRegistry
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const confirmedCommandQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: AppRunCommandRow,
      execute: (project) => sql`SELECT * FROM app_run_commands WHERE project = ${project}`,
    })
    const upsertCommand = SqlSchema.void({
      Request: AppRunCommandRow,
      execute: (confirmed) =>
        sql`INSERT INTO app_run_commands ${sql.insert(confirmed)}
            ON CONFLICT (project) DO UPDATE SET command = excluded.command`,
    })

    const folderOf = (project: ProjectId) =>
      Effect.gen(function* () {
        const listed = (yield* registry.list).find(({ record }) => record.id === project)
        return listed === undefined ? yield* new ProjectNotFound({ project }) : listed.record.repo
      })

    const confirmedCommandOf: AppRunCommands["Service"]["confirmedCommandOf"] = (project) =>
      confirmedCommandQuery(project).pipe(
        Effect.map(Option.map(({ command }) => command)),
        Effect.mapError(stateError),
      )

    return AppRunCommands.of({
      confirmedCommandOf,

      commandStateOf: (project) =>
        Effect.gen(function* () {
          const folder = yield* folderOf(project)
          const confirmed = yield* confirmedCommandOf(project)
          if (Option.isSome(confirmed)) return { _tag: "Confirmed", command: confirmed.value }
          const found = yield* findAppRunCommandInFolder(fs, path, folder)
          return Option.isSome(found)
            ? { _tag: "WaitingForUserToConfirm", found: found.value }
            : { _tag: "NoAppRunCommandFound" }
        }),

      confirm: (project, command) =>
        folderOf(project).pipe(
          Effect.andThen(upsertCommand({ project, command }).pipe(Effect.mapError(stateError))),
        ),

      forgetConfirmed: (project) =>
        sql`DELETE FROM app_run_commands WHERE project = ${project}`.pipe(
          Effect.asVoid,
          Effect.mapError(stateError),
        ),
    })
  }),
)
