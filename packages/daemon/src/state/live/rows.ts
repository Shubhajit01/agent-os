import {
  Actor,
  Change,
  Discussion,
  HistoryEntry,
  PullRequestText,
  Requirement,
  RequirementId,
  RequirementMessage,
  StructuredRequirement,
  Task,
  TaskId,
  TaskPr,
  TaskSpec,
} from "@agent-os/domain"
import { Schema } from "effect"
import { json, nullable, row } from "../../sql/index.ts"

/**
 * The tables as Effect Schemas: the only mapping between rows and domain models. Each decoded
 * value is a domain model (camelCase keys, absent optional fields); each encoded value is a row
 * (snake_case columns, `NULL`, JSON text). `ProjectStateStoreSqlite` decodes every query result and encodes
 * every insert with these, so it has no hand-written mappers. `ProjectStateStoreSqlite.test.ts` checks that
 * each `*Row` schema has exactly the columns of its table in `migrations.ts`.
 */

/** The project of a row. Domain models have no project: it is only a column. */
const projectId = { projectId: Schema.String }

/** A requirement's `structured` column. */
export const StructuredColumn = json(StructuredRequirement)

/** A task's `lease_until` column: epoch milliseconds. */
export const LeaseColumn = Schema.DateTimeUtcFromMillis

// requirements

const requirementColumns = {
  ...Requirement.fields,
  structured: nullable(StructuredColumn),
  lockedAt: nullable(Requirement.fields.lockedAt.schema),
  replaces: nullable(Requirement.fields.replaces.schema),
  replacedBy: nullable(Requirement.fields.replacedBy.schema),
}

/** A `requirements` row, decoded to a `Requirement`. */
export const RequirementFromRow = row(requirementColumns)

/** A whole `requirements` row, for inserts. */
export const RequirementRow = row({ ...projectId, ...requirementColumns })

/** A `requirements` row as Drizzle reads it (camelCase keys), decoded to a `Requirement`. */
export const RequirementFromDrizzleRow = Schema.Struct(requirementColumns)

/** A whole `requirements` row as Drizzle inserts it (camelCase keys). */
export const RequirementDrizzleRow = Schema.Struct({ ...projectId, ...requirementColumns })

// requirement_messages

/** A `requirement_messages` row, decoded to a `RequirementMessage`. */
export const RequirementMessageFromRow = row(RequirementMessage.fields)

/** A whole `requirement_messages` row, for inserts. */
export const RequirementMessageRow = row({
  ...projectId,
  requirementId: RequirementId,
  ...RequirementMessage.fields,
})

/** A `requirement_messages` row as Drizzle reads it, decoded to a `RequirementMessage`. */
export const RequirementMessageFromDrizzleRow = Schema.Struct(RequirementMessage.fields)

/** A whole `requirement_messages` row as Drizzle inserts it. */
export const RequirementMessageDrizzleRow = Schema.Struct({
  ...projectId,
  requirementId: RequirementId,
  ...RequirementMessage.fields,
})

// tasks

/** A task's `spec` column. */
export const SpecColumn = json(TaskSpec)

/** A task's `pull_request_text` column. */
export const PullRequestTextColumn = json(PullRequestText)

/** `dependsOn` and `pr` are not columns of `tasks`: see `TaskFromRow`. */
const { dependsOn, pr, ...taskFields } = Task.fields
const taskColumns = {
  ...taskFields,
  parent: nullable(TaskId),
  spec: SpecColumn,
  claimedBy: nullable(taskFields.claimedBy.schema),
  leaseUntil: nullable(LeaseColumn),
  pullRequestText: nullable(PullRequestTextColumn),
  note: nullable(taskFields.note.schema),
}

/**
 * A `tasks` row with two computed columns (`TASK_COLUMNS`), decoded to a `Task`: `depends_on`
 * (a JSON array from `edges`) and `pr` (a JSON object from `pr_number`, `pr_url` and `pr_closed_at`, or `NULL`).
 */
export const TaskFromRow = row({
  ...taskColumns,
  dependsOn: json(dependsOn),
  pr: nullable(json(pr.schema)),
})

/** A whole `tasks` row, for inserts. The PR columns are set later, by `pr.linked`. */
export const TaskRow = row({
  ...projectId,
  ...taskColumns,
  prNumber: Schema.NullOr(TaskPr.fields.number),
  prUrl: Schema.NullOr(TaskPr.fields.url),
  prClosedAt: Schema.NullOr(TaskPr.fields.closedAt.schema),
})

/** The SQL that gives the computed columns of `TaskFromRow`, for a `tasks` table named `t`. */
export const TASK_COLUMNS = `t.*,
  (SELECT json_group_array(e.to_task) FROM edges e
    WHERE e.project_id = t.project_id AND e.from_task = t.id) AS depends_on,
  CASE WHEN t.pr_number IS NULL THEN NULL
    WHEN t.pr_closed_at IS NULL THEN json_object('number', t.pr_number, 'url', t.pr_url)
    ELSE json_object('number', t.pr_number, 'url', t.pr_url, 'closedAt', t.pr_closed_at) END AS pr`

// edges

/** An `edges` row: `fromTask` waits for `toTask`. */
export const EdgeRow = row({ ...projectId, fromTask: TaskId, toTask: TaskId })

// discussions

const discussionColumns = {
  ...Discussion.fields,
  blocks: json(Discussion.fields.blocks),
  answer: nullable(Discussion.fields.answer.schema),
}

/** A `discussions` row, decoded to a `Discussion`. */
export const DiscussionFromRow = row(discussionColumns)

/** A whole `discussions` row, for inserts. */
export const DiscussionRow = row({ ...projectId, ...discussionColumns })

// history

const historyColumns = {
  ...HistoryEntry.fields,
  actor: json(Actor),
  change: json(Change),
}

/** A `history` row, decoded to a `HistoryEntry`. */
export const HistoryFromRow = row(historyColumns)

/** A `history` row, for inserts. `seq` is made by SQLite. */
export const HistoryRow = row({ ...projectId, ...historyColumns })

// forgetting

/** Set only inside `deleteProjectState` (`ProjectRegistry.forget`): the one path that may delete history rows. */
export const ForgettingRow = row(projectId)

/** Each table, its row schema, and the columns SQLite makes itself. */
export const TABLES = {
  requirements: { row: RequirementRow, generated: [] },
  requirement_messages: { row: RequirementMessageRow, generated: [] },
  tasks: { row: TaskRow, generated: [] },
  edges: { row: EdgeRow, generated: [] },
  discussions: { row: DiscussionRow, generated: [] },
  history: { row: HistoryRow, generated: ["seq"] },
  forgetting: { row: ForgettingRow, generated: [] },
} as const
