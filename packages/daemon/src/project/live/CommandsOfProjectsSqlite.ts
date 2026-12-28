import { ProjectCommands } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { json, row } from "../../sql/index.ts"
import { stateError } from "../../state/index.ts"
import { CommandsOfProjects } from "../CommandsOfProjects.ts"
import { ProjectRegistry } from "../ProjectRegistry.ts"
import { findCommandsInFolder } from "./findCommandsInFolder.ts"
import { findFolderOfProject } from "./findFolderOfProject.ts"

/** The `project_commands` table: the commands of each project whose user confirmed them. */
export const ProjectCommandsRow = row({
  project: Schema.String,
  commands: json(ProjectCommands),
})

/**
 * `CommandsOfProjects` on the `project_commands` table of the state database. The commands that
 * are not confirmed yet are read from the user's folder each time, and not saved.
 * Needs `SqlClient` (`StateDatabaseSqlite`), `ProjectRegistry`, `FileSystem` and `Path`.
 */
export const CommandsOfProjectsSqlite = Layer.effect(
  CommandsOfProjects,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const registry = yield* ProjectRegistry
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const confirmedCommandsQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: ProjectCommandsRow,
      execute: (project) => sql`SELECT * FROM project_commands WHERE project = ${project}`,
    })
    const upsertCommands = SqlSchema.void({
      Request: ProjectCommandsRow,
      execute: (confirmed) =>
        sql`INSERT INTO project_commands ${sql.insert(confirmed)}
            ON CONFLICT (project) DO UPDATE SET commands = excluded.commands`,
    })

    const confirmedCommandsOf: CommandsOfProjects["Service"]["confirmedCommandsOf"] = (project) =>
      confirmedCommandsQuery(project).pipe(
        Effect.map(Option.map(({ commands }) => commands)),
        Effect.mapError(stateError),
      )

    return CommandsOfProjects.of({
      confirmedCommandsOf,

      stateOf: (project) =>
        Effect.gen(function* () {
          const folder = yield* findFolderOfProject(registry, project)
          const confirmed = yield* confirmedCommandsOf(project)
          if (Option.isSome(confirmed)) return { _tag: "Confirmed", commands: confirmed.value }
          const found = yield* findCommandsInFolder(fs, path, folder)
          return { _tag: "WaitingForUserToConfirm", found }
        }),

      confirm: (project, commands) =>
        findFolderOfProject(registry, project).pipe(
          Effect.andThen(upsertCommands({ project, commands }).pipe(Effect.mapError(stateError))),
        ),
    })
  }),
)
