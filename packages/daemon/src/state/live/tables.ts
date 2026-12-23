import type { Discussion, RequirementStatus, TaskStatus } from "@agent-os/domain"
import { defineRelations } from "drizzle-orm"
import { integer, primaryKey, sqliteTableCreator, text } from "drizzle-orm/sqlite-core"

/**
 * The Drizzle view of the requirement tables in `migrations.ts`: only to build queries.
 * `migrations.ts` still makes and changes the tables (`SqliteMigrator`), so files made before
 * keep working. `rows.ts` still maps a row to a domain model. `ProjectStateStoreSqlite.test.ts`
 * checks that each table here has exactly the columns of the real table.
 * TRIAL (2026-12-23): only the requirement part of `ProjectStateStoreSqlite` uses Drizzle.
 */

/** Keys in camelCase, columns in snake_case: `requirementId` is the column `requirement_id`. */
const table = sqliteTableCreator((name) => name, "snake_case")

export const requirements = table(
  "requirements",
  {
    projectId: text().notNull(),
    id: text().notNull(),
    version: integer().notNull(),
    text: text().notNull(),
    status: text().$type<RequirementStatus>().notNull(),
    structured: text(),
    lockedAt: text(),
    replaces: text(),
    replacedBy: text(),
  },
  (requirement) => [primaryKey({ columns: [requirement.projectId, requirement.id] })],
)

export const requirementMessages = table(
  "requirement_messages",
  {
    projectId: text().notNull(),
    requirementId: text().notNull(),
    seq: integer().notNull(),
    role: text().notNull(),
    text: text().notNull(),
    at: text().notNull(),
  },
  (message) => [primaryKey({ columns: [message.projectId, message.requirementId, message.seq] })],
)

/** Only the columns that the requirement part reads. Tasks are not on Drizzle in this trial. */
export const tasks = table(
  "tasks",
  {
    projectId: text().notNull(),
    id: text().notNull(),
    requirementId: text().notNull(),
    requirementVersion: integer().notNull(),
    status: text().$type<TaskStatus>().notNull(),
  },
  (task) => [primaryKey({ columns: [task.projectId, task.id] })],
)

/** Only the columns that the requirement part reads. */
export const discussions = table(
  "discussions",
  {
    projectId: text().notNull(),
    id: text().notNull(),
    requirementId: text().notNull(),
    status: text().$type<Discussion["status"]>().notNull(),
  },
  (discussion) => [primaryKey({ columns: [discussion.projectId, discussion.id] })],
)

/** What `with: { messages: true }` follows. Each key is the project plus the requirement. */
export const relations = defineRelations(
  { requirements, requirementMessages, tasks, discussions },
  (r) => ({
    requirements: {
      messages: r.many.requirementMessages({
        from: [r.requirements.projectId, r.requirements.id],
        to: [r.requirementMessages.projectId, r.requirementMessages.requirementId],
      }),
      tasks: r.many.tasks({
        from: [r.requirements.projectId, r.requirements.id],
        to: [r.tasks.projectId, r.tasks.requirementId],
      }),
      discussions: r.many.discussions({
        from: [r.requirements.projectId, r.requirements.id],
        to: [r.discussions.projectId, r.discussions.requirementId],
      }),
    },
  }),
)
