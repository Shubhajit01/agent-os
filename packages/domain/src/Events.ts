import { Schema } from "effect"
import { Actor } from "./Actor.ts"
import {
  AttemptId,
  DeviceId,
  DiscussionId,
  EventId,
  ProjectId,
  RequirementId,
  TaskId,
} from "./Ids.ts"
import { CompiledRequirement, RequirementText, RequirementVersion } from "./Requirement.ts"
import { TaskSpec } from "./Task.ts"

/**
 * The durable Core state is an append-only event log in the project's SQLite file
 * (docs/core-state.md). No signing in Phase 1.
 * Each event type has one schema: it gives the runtime check, the TS type and the JSON Schema.
 * Payloads are a first cut; they change with the ACP traces and the evals.
 */

/** Finished work kept when a subtree is discarded (invariant 7): refs only; git and the forge hold the content. */
export const DiscardedWork = Schema.Struct({
  task: TaskId,
  commits: Schema.Array(Schema.String),
  prs: Schema.Array(Schema.Int),
})

/** Why an attempt ends. A closed set; `detail` carries the text. */
export const ReleaseReason = Schema.Literals(["finished", "expired", "failed", "cancelled"])
export type ReleaseReason = typeof ReleaseReason.Type

const def = <const T extends string, P extends Schema.Struct.Fields>(type: T, payload: P) =>
  Schema.Struct({ type: Schema.Literal(type), payload: Schema.Struct(payload) })

/** The closed set of event kinds. A delete is always an explicit event (ADR-9c). */
export const EventBody = Schema.Union([
  // Requirement
  def("requirement.created", { requirement: RequirementId, text: RequirementText }),
  def("requirement.revised", {
    requirement: RequirementId,
    version: RequirementVersion,
    text: RequirementText,
  }),
  def("requirement.compiled", { compiled: CompiledRequirement }),
  // Discussion
  def("discussion.opened", {
    discussion: DiscussionId,
    requirement: RequirementId,
    question: Schema.NonEmptyString,
    blocks: Schema.Array(TaskId),
  }),
  def("discussion.resolved", { discussion: DiscussionId, answer: Schema.String }),
  // Planning
  def("task.planned", {
    task: TaskId,
    requirement: RequirementId,
    version: RequirementVersion,
    parent: Schema.optionalKey(TaskId),
    dependsOn: Schema.Array(TaskId),
    spec: TaskSpec,
  }),
  def("task.edge.added", { from: TaskId, to: TaskId }),
  // Execution
  /** Also starts the attempt, on branch `agent-os/<task>/<attempt>`. */
  def("task.claimed", {
    task: TaskId,
    attempt: Schema.Int,
    attemptId: AttemptId,
    holder: DeviceId,
    branch: Schema.String,
    leaseUntil: Schema.DateTimeUtcFromString,
  }),
  def("task.released", {
    task: TaskId,
    attemptId: AttemptId,
    reason: ReleaseReason,
    detail: Schema.String,
  }),
  // Result
  def("task.verified", { task: TaskId, attemptId: AttemptId }),
  /** The PR of one attempt. Found again by its branch after a crash (invariant 9). */
  def("pr.linked", {
    task: TaskId,
    attemptId: AttemptId,
    branch: Schema.String,
    pr: Schema.Int,
  }),
  def("task.done", {
    task: TaskId,
    result: Schema.Union([
      Schema.Struct({ kind: Schema.Literal("merged"), pr: Schema.Int, commit: Schema.String }),
      Schema.Struct({ kind: Schema.Literal("no-change"), reason: Schema.String }),
    ]),
  }),
  def("task.failed", { task: TaskId, attemptId: AttemptId, reason: Schema.String }),
  // Change
  def("subtree.discarded", {
    requirement: RequirementId,
    version: RequirementVersion,
    root: TaskId,
    tasks: Schema.Array(TaskId),
    work: Schema.Array(DiscardedWork),
  }),
])
export type EventBody = typeof EventBody.Type

/** Envelope fields shared by every event. */
export const EventHeader = Schema.Struct({
  v: Schema.Literal(1),
  id: EventId,
  project: ProjectId,
  occurredAt: Schema.DateTimeUtcFromString,
  actor: Actor,
  subject: Schema.String,
  correlationId: Schema.optionalKey(Schema.String),
  causationId: Schema.optionalKey(EventId),
  idempotencyKey: Schema.String,
})

/** One event of the Core state log. */
export const LedgerEvent = Schema.Struct({ ...EventHeader.fields, body: EventBody })
export type LedgerEvent = typeof LedgerEvent.Type
