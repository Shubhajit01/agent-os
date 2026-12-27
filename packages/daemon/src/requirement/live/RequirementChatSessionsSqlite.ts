import { AgentName, ProjectId, RequirementId } from "@agent-os/domain"
import { Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { ResumableSession } from "../../agent/index.ts"
import { json, row } from "../../sql/index.ts"
import { stateError } from "../../state/index.ts"
import { RequirementChatSessions } from "../RequirementChatSessions.ts"

const requirementKey = { projectId: ProjectId, requirementId: RequirementId }

/** The `requirement_chat_sessions` table: the session that the next reply of a chat continues. */
export const RequirementChatSessionRow = row({
  ...requirementKey,
  agent: AgentName,
  session: json(ResumableSession),
})

/**
 * `RequirementChatSessions` on the `requirement_chat_sessions` table of the state database.
 * Needs `SqlClient` (`StateDatabaseSqlite`).
 */
export const RequirementChatSessionsSqlite = Layer.effect(
  RequirementChatSessions,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient

    const deleteAndReturnSession = SqlSchema.findOneOption({
      Request: Schema.Struct(requirementKey),
      Result: RequirementChatSessionRow,
      execute: ({ projectId, requirementId }) =>
        sql`DELETE FROM requirement_chat_sessions
            WHERE project_id = ${projectId} AND requirement_id = ${requirementId}
            RETURNING *`,
    })
    const upsertSession = SqlSchema.void({
      Request: RequirementChatSessionRow,
      execute: (saved) =>
        sql`INSERT INTO requirement_chat_sessions ${sql.insert(saved)}
            ON CONFLICT (project_id, requirement_id)
            DO UPDATE SET agent = excluded.agent, session = excluded.session`,
    })

    return RequirementChatSessions.of({
      take: (projectId, requirementId, agent) =>
        deleteAndReturnSession({ projectId, requirementId }).pipe(
          Effect.map(Option.filter((saved) => saved.agent === agent)),
          Effect.map(Option.map(({ session }) => session)),
          Effect.mapError(stateError),
        ),

      save: (projectId, requirementId, agent, session) =>
        upsertSession({ projectId, requirementId, agent, session }).pipe(
          Effect.mapError(stateError),
        ),

      forget: (projectId, requirementId) =>
        deleteAndReturnSession({ projectId, requirementId }).pipe(
          Effect.asVoid,
          Effect.mapError(stateError),
        ),
    })
  }),
)
