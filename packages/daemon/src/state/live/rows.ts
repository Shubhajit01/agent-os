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

const projectId = { projectId: Schema.String }

// requirements

const requirementColumns = {
  ...Requirement.fields,
  compiled: nullable(json(CompiledRequirement)),
}

/** A `requirements` row, decoded to a `Requirement`. */
export const RequirementFromRow = Schema.Struct(requirementColumns)

/** A whole `requirements` row, for inserts. */
export const RequirementRow = Schema.Struct({ ...projectId, ...requirementColumns }).pipe(
  Schema.encodeKeys({ projectId: "project_id" }),
)

// tasks

const taskColumns = {
  id: Task.fields.id,
  requirementId: Task.fields.requirementId,
  requirementVersion: Task.fields.requirementVersion,
  parent: nullable(TaskId),
  spec: json(TaskSpec),
  status: Task.fields.status,
  claimedBy: nullable(Task.fields.claimedBy.schema),
  leaseUntil: nullable(Schema.DateTimeUtcFromMillis),
  attempts: Task.fields.attempts,
  note: nullable(Schema.String),
}
const taskKeys = {
  requirementId: "requirement_id",
  requirementVersion: "requirement_version",
  claimedBy: "claimed_by",
  leaseUntil: "lease_until",
} as const

/**
 * A `tasks` row with two computed columns, decoded to a `Task`: `depends_on` (a JSON array
 * from `edges`) and `pr` (a JSON object from `pr_number` and `pr_url`, or `NULL`).
 */
export const TaskFromRow = Schema.Struct({
  ...taskColumns,
  dependsOn: json(Schema.Array(TaskId)),
  pr: nullable(json(TaskPr)),
}).pipe(Schema.encodeKeys({ ...taskKeys, dependsOn: "depends_on" }))

/** A whole `tasks` row, for inserts. The PR columns are set later, by `pr.linked`. */
export const TaskRow = Schema.Struct({
  ...projectId,
  ...taskColumns,
  prNumber: Schema.NullOr(Schema.Int),
  prUrl: Schema.NullOr(Schema.String),
}).pipe(
  Schema.encodeKeys({
    ...taskKeys,
    projectId: "project_id",
    prNumber: "pr_number",
    prUrl: "pr_url",
  }),
)

/** The SQL that gives the computed columns of `TaskFromRow`, for a `tasks` table named `t`. */
export const TASK_COLUMNS = `t.*,
  (SELECT json_group_array(e.to_task) FROM edges e
    WHERE e.project_id = t.project_id AND e.from_task = t.id) AS depends_on,
  CASE WHEN t.pr_number IS NULL THEN NULL
    ELSE json_object('number', t.pr_number, 'url', t.pr_url) END AS pr`

// edges

export const EdgeRow = Schema.Struct({
  ...projectId,
  fromTask: TaskId,
  toTask: TaskId,
}).pipe(Schema.encodeKeys({ projectId: "project_id", fromTask: "from_task", toTask: "to_task" }))

// discussions

const discussionColumns = {
  ...Discussion.fields,
  blocks: json(Discussion.fields.blocks),
  answer: nullable(Schema.String),
}

/** A `discussions` row, decoded to a `Discussion`. */
export const DiscussionFromRow = Schema.Struct(discussionColumns).pipe(
  Schema.encodeKeys({ requirementId: "requirement_id" }),
)

/** A whole `discussions` row, for inserts. */
export const DiscussionRow = Schema.Struct({ ...projectId, ...discussionColumns }).pipe(
  Schema.encodeKeys({ projectId: "project_id", requirementId: "requirement_id" }),
)

// history

const historyColumns = {
  ...HistoryEntry.fields,
  actor: json(Actor),
  change: json(Change),
}

/** A `history` row, decoded to a `HistoryEntry`. */
export const HistoryFromRow = Schema.Struct(historyColumns)

/** A `history` row, for inserts. `seq` is made by SQLite. */
export const HistoryRow = Schema.Struct({ ...projectId, ...historyColumns }).pipe(
  Schema.encodeKeys({ projectId: "project_id" }),
)

// forgetting

/** Set only inside `Store.forgetProject`: the one path that may delete history rows. */
export const ForgettingRow = Schema.Struct(projectId).pipe(
  Schema.encodeKeys({ projectId: "project_id" }),
)

/** Each table, its row schema, and the columns SQLite makes itself. */
export const TABLES = {
  requirements: { row: RequirementRow, generated: [] },
  tasks: { row: TaskRow, generated: [] },
  edges: { row: EdgeRow, generated: [] },
  discussions: { row: DiscussionRow, generated: [] },
  history: { row: HistoryRow, generated: ["seq"] },
  forgetting: { row: ForgettingRow, generated: [] },
} as const
