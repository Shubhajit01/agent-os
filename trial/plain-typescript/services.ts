import type {
  AgentUpdate,
  Change,
  ProjectId,
  Requirement,
  RequirementId,
  Task,
  TaskId,
} from "./domain.ts"
import type {
  AgentStartError,
  ChangeError,
  ClaimLost,
  RequirementCannotBeReplaced,
  RequirementNotFound,
  WorkspaceError,
} from "./errors.ts"
import type { Result } from "./result.ts"

/**
 * The reads and writes of the Core state. Both the store and an open transaction have them, so
 * a step that must join a transaction takes a `StateAccess` argument.
 */
export interface StateAccess {
  readonly apply: (project: ProjectId, change: Change) => Promise<Result<void, ChangeError>>
  readonly requirement: (
    project: ProjectId,
    id: RequirementId,
  ) => Promise<Result<Requirement, RequirementNotFound>>
  readonly tasksOf: (project: ProjectId, requirement: RequirementId) => Promise<ReadonlyArray<Task>>
}

export interface ProjectStateStore extends StateAccess {
  /**
   * Runs `body` in one transaction and gives it the transaction's `StateAccess`. An error
   * result or a throw rolls back all of it. The body must use the access it gets, not the
   * store: the store waits for the transaction to end, so a call to it inside would wait forever.
   */
  readonly transaction: <Value, Failure>(
    body: (transaction: StateAccess) => Promise<Result<Value, Failure>>,
  ) => Promise<Result<Value, Failure | ChangeError>>
  /** Moves the claim's lease on. `ClaimLost` when this device no longer holds the claim. */
  readonly heartbeat: (project: ProjectId, task: TaskId) => Promise<Result<void, ClaimLost>>
}

export interface ChangeManager {
  /** Inside the lock's transaction: discards the unfinished tasks of the replaced requirement. */
  readonly discardWorkOfReplacedRequirement: (
    transaction: StateAccess,
    project: ProjectId,
    replacement: Requirement,
  ) => Promise<Result<ReadonlyArray<TaskId>, RequirementCannotBeReplaced | ChangeError>>
}

export interface Workspace {
  readonly path: string
  readonly branch: string
}

export interface Workspaces {
  readonly prepare: (project: ProjectId, task: Task) => Promise<Result<Workspace, WorkspaceError>>
  readonly remove: (
    project: ProjectId,
    workspace: Workspace,
  ) => Promise<Result<void, WorkspaceError>>
}

export interface AgentSession {
  /**
   * Sends one prompt. The updates end with `TurnEnded`. An abort of `signal` cancels the turn.
   * May throw `AgentStreamBroke`.
   */
  readonly prompt: (text: string, signal: AbortSignal) => AsyncIterable<AgentUpdate>
  /** Stops the agent process. Safe to call more than once. */
  readonly close: () => Promise<void>
}

export interface AgentRuntime {
  /** Starts the agent in `cwd`. The caller must `close` the session, whatever happens. */
  readonly open: (input: {
    readonly cwd: string
    readonly access: "read-only" | "workspace-write"
  }) => Promise<Result<AgentSession, AgentStartError>>
}

export interface RunLog {
  readonly write: (
    project: ProjectId,
    task: TaskId,
    attempt: number,
    update: AgentUpdate,
  ) => Promise<void>
  readonly finish: (project: ProjectId, task: TaskId, attempt: number) => Promise<void>
}

/** Time, given as a service so that tests do not wait. */
export interface Clock {
  /** Waits `milliseconds`; ends early, with no error, when `signal` aborts. */
  readonly sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>
}

export interface Logger {
  readonly warning: (message: string, details?: unknown) => void
}
