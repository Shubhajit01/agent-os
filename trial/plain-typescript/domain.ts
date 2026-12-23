/**
 * A small copy of the domain types that the trial needs. In the real code these come from
 * `@agent-os/domain` (Effect Schema). A plain TypeScript version would use zod there.
 */
export type ProjectId = string & { readonly brand: "ProjectId" }
export type RequirementId = string & { readonly brand: "RequirementId" }
export type TaskId = string & { readonly brand: "TaskId" }

export type RequirementStatus = "draft" | "locked" | "planned" | "done" | "replaced" | "cancelled"

export interface Requirement {
  readonly id: RequirementId
  readonly status: RequirementStatus
  readonly text: string
  readonly structured?: { readonly goal: string }
  readonly replaces?: RequirementId
}

export type TaskStatus =
  "planned" | "claimed" | "running" | "verified" | "in_review" | "done" | "failed" | "discarded"

export interface Task {
  readonly id: TaskId
  readonly requirementId: RequirementId
  readonly status: TaskStatus
  readonly attempts: number
  readonly title: string
}

export type Change =
  | { readonly type: "requirement.locked"; readonly payload: { requirement: RequirementId } }
  | {
      readonly type: "requirement.replaced"
      readonly payload: { requirement: RequirementId; by: RequirementId }
    }
  | { readonly type: "task.discarded"; readonly payload: { task: TaskId } }
  | { readonly type: "task.started"; readonly payload: { task: TaskId; attempt: number } }

export type AgentUpdate =
  | { readonly kind: "Message"; readonly text: string }
  | { readonly kind: "TurnEnded"; readonly stopReason: string; readonly result?: string }

/** The agent's final answer of one attempt (a part of the real `RunOutcome`). */
export interface RunOutcome {
  readonly outcome: "changed" | "no-change" | "failed"
  readonly summary: string
}

/** The statuses that can still change. A replaced requirement's tasks in them are discarded. */
export const UNFINISHED_TASK_STATUSES: ReadonlyArray<TaskStatus> = [
  "planned",
  "claimed",
  "running",
  "verified",
  "in_review",
]

/** The statuses a requirement can be replaced from. */
export const REPLACEABLE_REQUIREMENT_STATUSES: ReadonlyArray<RequirementStatus> = [
  "locked",
  "planned",
]
