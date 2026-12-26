import { Schema } from "effect"
import {
  DeviceId,
  DiscussionId,
  PermissionRequestId,
  PermissionRuleId,
  ProjectId,
  RequirementId,
  TaskId,
} from "./Ids.ts"
import { RequirementStatus } from "./Requirement.ts"
import { TaskStatus } from "./Task.ts"

/** Domain errors. Each guard has its own error; there is no global bypass. */

export class TaskNotFound extends Schema.TaggedError<TaskNotFound>()("TaskNotFound", {
  task: TaskId,
}) {}

export class RequirementNotFound extends Schema.TaggedError<RequirementNotFound>()(
  "RequirementNotFound",
  { requirement: RequirementId },
) {}

/** The requirement is not a draft: it was locked (a change is a new one) or discarded. */
export class RequirementLocked extends Schema.TaggedError<RequirementLocked>()(
  "RequirementLocked",
  { requirement: RequirementId, status: RequirementStatus },
) {}

/** Lock needs a structured form: chat with the agent until it gives one. */
export class NotStructured extends Schema.TaggedError<NotStructured>()("NotStructured", {
  requirement: RequirementId,
}) {}

/**
 * Only a `locked` requirement is planned (slice 6a). A draft is still in refinement; a planned
 * one has tasks already (a change is a new requirement).
 */
export class RequirementNotLocked extends Schema.TaggedError<RequirementNotLocked>()(
  "RequirementNotLocked",
  { requirement: RequirementId, status: RequirementStatus },
) {}

/**
 * Only a `locked`, `waiting_for_approval`, `planned`, `failed` or `blocked` requirement can be replaced (`req change`) or
 * cancelled (`req cancel`) (slice 8, C6). A draft: chat more. A done one: add a new requirement.
 * A replaced or cancelled one: change the newest one. A discarded one: add a new requirement.
 */
export class RequirementCannotBeReplaced extends Schema.TaggedError<RequirementCannotBeReplaced>()(
  "RequirementCannotBeReplaced",
  { requirement: RequirementId, status: RequirementStatus },
) {}

/**
 * `req cancel` is refused: tasks of other requirements need contracts that this requirement's
 * unfinished tasks provide (slice 8, C7). Cancel or replace those requirements first, or replace
 * this one (the new plan must provide the contracts).
 */
export class RequirementHasDependents extends Schema.TaggedError<RequirementHasDependents>()(
  "RequirementHasDependents",
  { requirement: RequirementId, dependents: Schema.Array(TaskId) },
) {}

/** `requirement.approvePlan`: the requirement does not wait for the user's approval. */
export class PlanNotWaitingForApproval extends Schema.TaggedError<PlanNotWaitingForApproval>()(
  "PlanNotWaitingForApproval",
  { requirement: RequirementId, status: RequirementStatus },
) {}

/**
 * A plan is already running in this project on this daemon (one plan per project at a time:
 * a plan reads the project's open work). Wait for it to end, then plan again.
 */
export class PlanInProgress extends Schema.TaggedError<PlanInProgress>()("PlanInProgress", {
  project: ProjectId,
}) {}

/**
 * The planning agent's tasks break a rule of the task graph model (V1 to V7 in
 * docs/planning.md): two providers of a contract, a need nobody provides (with close names),
 * a cycle, an empty footprint, a bad path, or no tasks or too many. Nothing is stored.
 */
export class InvalidPlan extends Schema.TaggedError<InvalidPlan>()("InvalidPlan", {
  reason: Schema.String,
}) {}

export class DiscussionNotFound extends Schema.TaggedError<DiscussionNotFound>()(
  "DiscussionNotFound",
  { discussion: DiscussionId },
) {}

export class ProjectNotFound extends Schema.TaggedError<ProjectNotFound>()("ProjectNotFound", {
  project: ProjectId,
}) {}

/** Invariant 1: a task has at most one live claim. */
export class TaskAlreadyClaimed extends Schema.TaggedError<TaskAlreadyClaimed>()(
  "TaskAlreadyClaimed",
  { task: TaskId, holder: DeviceId },
) {}

/** The claim on a task ended (released, expired or ended task): the runner must stop. */
export class ClaimLost extends Schema.TaggedError<ClaimLost>()("ClaimLost", {
  task: TaskId,
}) {}

export class TaskNotClaimable extends Schema.TaggedError<TaskNotClaimable>()("TaskNotClaimable", {
  task: TaskId,
  status: TaskStatus,
}) {}

/** Invariant 2: the task graph never has a cycle. */
export class CycleDetected extends Schema.TaggedError<CycleDetected>()("CycleDetected", {
  path: Schema.Array(TaskId),
}) {}

/**
 * A change that does not fit its schema or the current rows: for example a task that does not
 * exist, or a task in a final status (`done`, `failed`, `discarded`: invariant 7).
 */
export class InvalidChange extends Schema.TaggedError<InvalidChange>()("InvalidChange", {
  change: Schema.String,
  reason: Schema.String,
}) {}

/** `agent-os settings set`: the value does not decode with the key's schema (`DeviceSettings`). */
export class InvalidSetting extends Schema.TaggedError<InvalidSetting>()("InvalidSetting", {
  key: Schema.String,
  reason: Schema.String,
}) {}

/**
 * The request is not waiting: the user answered it already, or its attempt ended (the agent
 * stopped, so nothing waits for the answer).
 */
export class PermissionRequestNotWaiting extends Schema.TaggedError<PermissionRequestNotWaiting>()(
  "PermissionRequestNotWaiting",
  { request: PermissionRequestId },
) {}

export class PermissionRuleNotFound extends Schema.TaggedError<PermissionRuleNotFound>()(
  "PermissionRuleNotFound",
  { rule: PermissionRuleId },
) {}
