import { Schema } from "effect"
import { AttemptId, DeviceId, RequirementId, TaskId } from "./Ids.ts"
import { RequirementVersion } from "./Requirement.ts"

/**
 * Task lifecycle. Each move is one event type, except `claimed` -> `running`: the agent
 * started, which only the local run log knows.
 * `ready` is not stored: a task is ready when it is `planned`, all its dependencies are
 * `done`, and no open discussion names it (invariant 8).
 * `done`, `failed`*, and `discarded` are final (* `failed` can be re-planned by a new subtree only).
 */
export const TaskStatus = Schema.Literals([
  "planned",
  "claimed",
  "running",
  "in_review", // a PR is open
  "verified",
  "done",
  "failed",
  "discarded",
])
export type TaskStatus = typeof TaskStatus.Type

/** What the planner writes for one task (payload of `task.planned`). */
export const TaskSpec = Schema.Struct({
  title: Schema.NonEmptyString,
  instructions: Schema.String,
  acceptanceCriteria: Schema.Array(Schema.String),
})
export type TaskSpec = typeof TaskSpec.Type

/** A claim is a lease with an expiry (invariant 1). */
export const Lease = Schema.Struct({
  holder: DeviceId,
  attempt: Schema.Int,
  attemptId: AttemptId,
  /** `agent-os/<task>/<attempt>`: one branch, and at most one PR, per attempt. */
  branch: Schema.String,
  leaseUntil: Schema.DateTimeUtcFromString,
})
export type Lease = typeof Lease.Type

/** The read model of one task (a projection of its events). */
export const Task = Schema.Struct({
  id: TaskId,
  requirementId: RequirementId,
  requirementVersion: RequirementVersion, // invariant 3: one version of one requirement
  parent: Schema.optionalKey(TaskId),
  dependsOn: Schema.Array(TaskId),
  spec: TaskSpec,
  status: TaskStatus,
  lease: Schema.optionalKey(Lease),
  attempts: Schema.Int,
})
export type Task = typeof Task.Type
