import {
  ProjectChatContent,
  type ProjectChatMessage,
  ProjectChatMessageId,
  ProjectId,
  type ProposalCard,
  ProposalCardId,
} from "@agent-os/domain"
import { DateTime, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { IdGenerator } from "../../ids/index.ts"
import { json, row } from "../../sql/index.ts"
import { stateError } from "../../state/index.ts"
import { ProjectChatSession, ProjectChatStore } from "../ProjectChatStore.ts"

export const MESSAGES_PER_PAGE = 50

/** The `project_chat_messages` table without `position`, which SQLite gives. */
export const ProjectChatMessageRow = row({
  id: ProjectChatMessageId,
  projectId: ProjectId,
  kind: Schema.String,
  content: json(ProjectChatContent),
  at: Schema.DateTimeUtcFromString,
})

/** The `project_chat_sessions` table. */
export const ProjectChatSessionRow = row({
  projectId: ProjectId,
  session: json(ProjectChatSession),
})

const messageOfRow = ({
  id,
  content,
  at,
}: typeof ProjectChatMessageRow.Type): ProjectChatMessage => ({
  id,
  content,
  at,
})

/**
 * `ProjectChatStore` on the state database. Needs `SqlClient` (`StateDatabaseSqlite`) and
 * `IdGenerator`.
 */
export const ProjectChatStoreSqlite = Layer.effect(
  ProjectChatStore,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const ids = yield* IdGenerator

    const insertMessage = SqlSchema.void({
      Request: ProjectChatMessageRow,
      execute: (message) => sql`INSERT INTO project_chat_messages ${sql.insert(message)}`,
    })
    const newestMessagesBelow = SqlSchema.findAll({
      Request: Schema.Struct({ project: ProjectId, before: Schema.NullOr(Schema.String) }),
      Result: ProjectChatMessageRow,
      execute: ({ project, before }) =>
        sql`SELECT id, project_id, kind, content, at FROM project_chat_messages
            WHERE project_id = ${project} AND (${before} IS NULL OR position <
              (SELECT position FROM project_chat_messages WHERE id = ${before}))
            ORDER BY position DESC LIMIT ${MESSAGES_PER_PAGE + 1}`,
    })
    const messagesFromUnanswered = SqlSchema.findAll({
      Request: ProjectId,
      Result: ProjectChatMessageRow,
      execute: (project) =>
        sql`SELECT id, project_id, kind, content, at FROM project_chat_messages
            WHERE project_id = ${project} AND position >= (
              SELECT position FROM project_chat_messages
              WHERE project_id = ${project} AND kind = 'UserMessage' AND position > coalesce(
                (SELECT max(position) FROM project_chat_messages
                 WHERE project_id = ${project} AND kind = 'AgentReply'), 0)
              ORDER BY position DESC LIMIT 1)
            ORDER BY position`,
    })
    const messagesAfterOne = SqlSchema.findAll({
      Request: Schema.Struct({ project: ProjectId, message: ProjectChatMessageId }),
      Result: ProjectChatMessageRow,
      execute: ({ project, message }) =>
        sql`SELECT id, project_id, kind, content, at FROM project_chat_messages
            WHERE project_id = ${project} AND position >
              (SELECT position FROM project_chat_messages WHERE id = ${message})
            ORDER BY position`,
    })
    const messageOfCard = SqlSchema.findOneOption({
      Request: ProposalCardId,
      Result: ProjectChatMessageRow,
      execute: (card) =>
        sql`SELECT id, project_id, kind, content, at FROM project_chat_messages
            WHERE kind = 'Proposal' AND json_extract(content, '$.card.id') = ${card}`,
    })
    const messagesWithWaitingCard = SqlSchema.findAll({
      Request: ProjectId,
      Result: ProjectChatMessageRow,
      execute: (project) =>
        sql`SELECT id, project_id, kind, content, at FROM project_chat_messages
            WHERE project_id = ${project} AND kind = 'Proposal'
              AND json_extract(content, '$.card.status._tag') = 'WaitingForUser'
            ORDER BY position`,
    })
    const updateContentOfCard = SqlSchema.void({
      Request: Schema.Struct({ card: ProposalCardId, content: json(ProjectChatContent) }),
      execute: ({ card, content }) =>
        sql`UPDATE project_chat_messages SET content = ${content}
            WHERE kind = 'Proposal' AND json_extract(content, '$.card.id') = ${card}`,
    })
    const deleteAndReturnSession = SqlSchema.findOneOption({
      Request: ProjectId,
      Result: ProjectChatSessionRow,
      execute: (project) =>
        sql`DELETE FROM project_chat_sessions WHERE project_id = ${project} RETURNING *`,
    })
    const upsertSession = SqlSchema.void({
      Request: ProjectChatSessionRow,
      execute: (saved) =>
        sql`INSERT INTO project_chat_sessions ${sql.insert(saved)}
            ON CONFLICT (project_id) DO UPDATE SET session = excluded.session`,
    })

    return ProjectChatStore.of({
      append: (projectId, content) =>
        Effect.gen(function* () {
          const id = ProjectChatMessageId.make(yield* ids.make("projectChatMessage"))
          const at = yield* DateTime.now
          yield* insertMessage({ id, projectId, kind: content._tag, content, at })
          return { id, content, at }
        }).pipe(Effect.mapError(stateError)),

      page: (project, before) =>
        newestMessagesBelow({ project, before: before ?? null }).pipe(
          Effect.map((newestFirst) => {
            const messages = newestFirst.slice(0, MESSAGES_PER_PAGE).map(messageOfRow).reverse()
            const oldest = messages[0]
            return newestFirst.length > MESSAGES_PER_PAGE && oldest !== undefined
              ? { messages, olderMessagesBefore: oldest.id }
              : { messages }
          }),
          Effect.mapError(stateError),
        ),

      findCard: (card) =>
        messageOfCard(card).pipe(
          Effect.map(
            Option.flatMap(({ projectId, content }) =>
              content._tag === "Proposal"
                ? Option.some({ project: projectId, card: content.card })
                : Option.none(),
            ),
          ),
          Effect.mapError(stateError),
        ),

      waitingCards: (project) =>
        messagesWithWaitingCard(project).pipe(
          Effect.map((rows) =>
            rows.flatMap(
              ({ content }): ReadonlyArray<ProposalCard> =>
                content._tag === "Proposal" ? [content.card] : [],
            ),
          ),
          Effect.mapError(stateError),
        ),

      saveCard: (card) =>
        updateContentOfCard({ card: card.id, content: { _tag: "Proposal", card } }).pipe(
          Effect.mapError(stateError),
        ),

      messagesSinceUnansweredMessage: (project) =>
        messagesFromUnanswered(project).pipe(
          Effect.map((rows) =>
            rows.length === 0 ? Option.none() : Option.some(rows.map(messageOfRow)),
          ),
          Effect.mapError(stateError),
        ),

      messagesAfter: (project, message) =>
        messagesAfterOne({ project, message }).pipe(
          Effect.map((rows) => rows.map(messageOfRow)),
          Effect.mapError(stateError),
        ),

      takeSession: (project) =>
        deleteAndReturnSession(project).pipe(
          Effect.map(Option.map(({ session }) => session)),
          Effect.mapError(stateError),
        ),

      saveSession: (projectId, session) =>
        upsertSession({ projectId, session }).pipe(Effect.mapError(stateError)),
    })
  }),
)
