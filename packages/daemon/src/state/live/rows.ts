import {
  Actor,
  Change,
  CompiledRequirement,
  DeviceId,
  DiscussionId,
  RequirementId,
  RequirementStatus,
  RequirementText,
  RequirementVersion,
  TaskId,
  TaskSpec,
  TaskStatus,
} from "@agent-os/domain"
import { Schema } from "effect"
import { Model } from "effect/schema"

/**
 * One Effect Schema per table: the only definition of a row. Column names are the field names.
 * `StoreSqlite` decodes every query with these; `rows.test.ts` checks them against the tables
 * that `migrations.ts` makes, so the two can never disagree.
 */

const ProjectColumn = Schema.String
const Nullable = Schema.NullOr

export class RequirementRow extends Model.Class<RequirementRow>("RequirementRow")({
  project_id: ProjectColumn,
  id: RequirementId,
  version: RequirementVersion,
  text: RequirementText,
  status: RequirementStatus,
  compiled: Nullable(Schema.fromJsonString(CompiledRequirement)),
}) {}

export class TaskRow extends Model.Class<TaskRow>("TaskRow")({
  project_id: ProjectColumn,
  id: TaskId,
  requirement_id: RequirementId,
  requirement_version: RequirementVersion,
  parent: Nullable(TaskId),
  spec: Schema.fromJsonString(TaskSpec),
  status: TaskStatus,
  claimed_by: Nullable(DeviceId),
  lease_until: Nullable(Schema.DateTimeUtcFromMillis),
  attempts: Schema.Int,
  pr_number: Nullable(Schema.Int),
  pr_url: Nullable(Schema.String),
  note: Nullable(Schema.String),
}) {}

export class EdgeRow extends Model.Class<EdgeRow>("EdgeRow")({
  project_id: ProjectColumn,
  from_task: TaskId,
  to_task: TaskId,
}) {}

export class DiscussionRow extends Model.Class<DiscussionRow>("DiscussionRow")({
  project_id: ProjectColumn,
  id: DiscussionId,
  requirement_id: RequirementId,
  question: Schema.NonEmptyString,
  blocks: Schema.fromJsonString(Schema.Array(TaskId)),
  status: Schema.Literals(["open", "resolved"]),
  answer: Nullable(Schema.String),
}) {}

export class HistoryRow extends Model.Class<HistoryRow>("HistoryRow")({
  seq: Model.GeneratedByDb(Schema.Int),
  project_id: ProjectColumn,
  subject: Schema.Union([TaskId, RequirementId, DiscussionId]),
  at: Schema.DateTimeUtcFromString,
  actor: Schema.fromJsonString(Actor),
  change: Schema.fromJsonString(Change),
}) {}

/** Set only inside `Store.forgetProject`: the one path that may delete history rows. */
export class ForgettingRow extends Model.Class<ForgettingRow>("ForgettingRow")({
  project_id: ProjectColumn,
}) {}

/** Each table and its row schema. */
export const TABLES = {
  requirements: RequirementRow,
  tasks: TaskRow,
  edges: EdgeRow,
  discussions: DiscussionRow,
  history: HistoryRow,
  forgetting: ForgettingRow,
} as const
