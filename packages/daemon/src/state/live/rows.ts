import {
  Actor,
  Change,
  CompiledRequirement,
  Discussion,
  HistoryEntry,
  Requirement,
  Task,
  TaskId,
  TaskPr,
  TaskSpec,
} from "@agent-os/domain"
import { Option, Predicate, Schema, SchemaGetter } from "effect"

/**
 * The tables as Effect Schemas: the only mapping between rows and domain models. Each decoded
 * value is a domain model (camelCase keys, absent optional fields); each encoded value is a row
 * (snake_case columns, `NULL`, JSON text). `StoreSqlite` decodes every query result and encodes
 * every insert with these, so it has no hand-written mappers. `StoreSqlite.test.ts` checks that
 * each `*Row` schema has exactly the columns of its table in `migrations.ts`.
 */

/** An optional domain field stored in a nullable column: absent <-> `NULL`. */
const nullable = <S extends Schema.Top>(schema: S) =>
  Schema.NullOr(Schema.toEncoded(schema)).pipe(
    Schema.decodeTo(Schema.optionalKey(schema), {
      decode: SchemaGetter.transformOptional((o) => Option.filter(o, Predicate.isNotNull)),
      encode: SchemaGetter.transformOptional((o) => Option.orElseSome(o, () => null)),
    }),
  )

/** A field stored as JSON text. */
const json = Schema.fromJsonString

/** The SQL column of a domain field: `requirementId` -> `requirement_id`. */
const column = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** A struct whose encoded keys are the SQL columns of its fields. */
const row = <const F extends Schema.Struct.Fields>(fields: F) =>
  Schema.Struct(fields).pipe(
    Schema.encodeKeys(
      Object.fromEntries(Object.keys(fields).map((k) => [k, column(k)])) as {
        readonly [K in keyof F]?: string
      },
    ),
  )

/** The project of a row. Domain models have no project: it is only a column. */
const projectId = { projectId: Schema.String }

/** A task's `compiled` column. */
export const CompiledColumn = json(CompiledRequirement)

/** A task's `lease_until` column: epoch milliseconds. */
export const LeaseColumn = Schema.DateTimeUtcFromMillis

// requirements

const requirementColumns = { ...Requirement.fields, compiled: nullable(CompiledColumn) }

/** A `requirements` row, decoded to a `Requirement`. */
export const RequirementFromRow = row(requirementColumns)

/** A whole `requirements` row, for inserts. */
export const RequirementRow = row({ ...projectId, ...requirementColumns })

// tasks

/** `dependsOn` and `pr` are not columns of `tasks`: see `TaskFromRow`. */
const { dependsOn, pr, ...taskFields } = Task.fields
const taskColumns = {
  ...taskFields,
  parent: nullable(TaskId),
  spec: json(TaskSpec),
  claimedBy: nullable(taskFields.claimedBy.schema),
  leaseUntil: nullable(LeaseColumn),
  note: nullable(taskFields.note.schema),
}

/**
 * A `tasks` row with two computed columns (`TASK_COLUMNS`), decoded to a `Task`: `depends_on`
 * (a JSON array from `edges`) and `pr` (a JSON object from `pr_number` and `pr_url`, or `NULL`).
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
})

/** The SQL that gives the computed columns of `TaskFromRow`, for a `tasks` table named `t`. */
export const TASK_COLUMNS = `t.*,
  (SELECT json_group_array(e.to_task) FROM edges e
    WHERE e.project_id = t.project_id AND e.from_task = t.id) AS depends_on,
  CASE WHEN t.pr_number IS NULL THEN NULL
    ELSE json_object('number', t.pr_number, 'url', t.pr_url) END AS pr`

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

/** Set only inside `Store.forgetProject`: the one path that may delete history rows. */
export const ForgettingRow = row(projectId)

/** Each table, its row schema, and the columns SQLite makes itself. */
export const TABLES = {
  requirements: { row: RequirementRow, generated: [] },
  tasks: { row: TaskRow, generated: [] },
  edges: { row: EdgeRow, generated: [] },
  discussions: { row: DiscussionRow, generated: [] },
  history: { row: HistoryRow, generated: ["seq"] },
  forgetting: { row: ForgettingRow, generated: [] },
} as const
