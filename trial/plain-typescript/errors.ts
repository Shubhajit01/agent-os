import type { RequirementId, TaskId } from "./domain.ts"

/**
 * Expected errors are plain objects with a `kind`. A `switch` on `kind` lets the compiler
 * check that the caller handles each one.
 */
export interface RequirementNotFound {
  readonly kind: "RequirementNotFound"
  readonly requirement: RequirementId
}
export interface RequirementLocked {
  readonly kind: "RequirementLocked"
  readonly requirement: RequirementId
}
export interface NotStructured {
  readonly kind: "NotStructured"
  readonly requirement: RequirementId
}
export interface RequirementCannotBeReplaced {
  readonly kind: "RequirementCannotBeReplaced"
  readonly requirement: RequirementId
}
/** The database refused a change or failed. */
export interface ChangeError {
  readonly kind: "ChangeError"
  readonly reason: string
}
export interface ClaimLost {
  readonly kind: "ClaimLost"
  readonly task: TaskId
}
export interface WorkspaceError {
  readonly kind: "WorkspaceError"
  readonly reason: string
}
export interface AgentStartError {
  readonly kind: "AgentStartError"
  readonly reason: string
}
export interface AgentProtocolError {
  readonly kind: "AgentProtocolError"
  readonly reason: string
}
/** A pause, a daemon stop or a discard stopped the attempt before its end. */
export interface AttemptStopped {
  readonly kind: "AttemptStopped"
}

/**
 * Thrown, not returned: an agent stream can only end or throw. The runner turns it into an
 * `AgentProtocolError` result. The compiler does not see this throw.
 */
export class AgentStreamBroke extends Error {}
