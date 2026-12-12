import { Schema } from "effect"
import { DeviceId, DiscussionId, EventId, ProjectId, RequirementId, TaskId } from "./Ids.ts"
import { TaskStatus } from "./Task.ts"

/** Domain errors. Each guard has its own error; there is no global bypass. */

export class TaskNotFound extends Schema.TaggedError<TaskNotFound>()("TaskNotFound", {
  task: TaskId,
}) {}

export class RequirementNotFound extends Schema.TaggedError<RequirementNotFound>()(
  "RequirementNotFound",
  { requirement: RequirementId },
) {}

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

export class TaskNotClaimable extends Schema.TaggedError<TaskNotClaimable>()("TaskNotClaimable", {
  task: TaskId,
  status: TaskStatus,
}) {}

/** Invariant 2: the task graph never has a cycle. */
export class CycleDetected extends Schema.TaggedError<CycleDetected>()("CycleDetected", {
  path: Schema.Array(TaskId),
}) {}

/** Invariant 7: a discarded task never changes again. */
export class TaskFrozen extends Schema.TaggedError<TaskFrozen>()("TaskFrozen", {
  task: TaskId,
}) {}

/** Invariant 5: every event is schema-valid and signed. */
export class InvalidEvent extends Schema.TaggedError<InvalidEvent>()("InvalidEvent", {
  event: Schema.optionalKey(EventId),
  reason: Schema.String,
}) {}
