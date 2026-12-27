import type {
  Actor,
  Change,
  ClaimLost,
  Discussion,
  DiscussionId,
  HistoryEntry,
  HistoryPage,
  HistoryPosition,
  ProjectId,
  Requirement,
  RequirementId,
  RequirementMessage,
  RequirementNotFound,
  Task,
  TaskAlreadyClaimed,
  TaskId,
  TaskNotClaimable,
  TaskNotFound,
} from "@agent-os/domain"
import { Context, type DateTime, type Duration, type Effect } from "effect"
import type { ChangeError } from "./ChangeError.ts"
import type { StateError } from "./Errors.ts"

/**
 * The Core state: plain tables in one SQLite file for all projects, `~/.agent-os/agent-os.sqlite`
 * (docs/state.md). Each row has a `project_id`. Tables: `requirements`,
 * `requirement_messages` (the refinement chat), `tasks` (status,
 * claim, attempts, PR and note are columns), `edges`, `discussions`, and the append-only
 * `history`. One service with plain functions, not one service per table.
 * The live Layer opens the file and runs the migrations when the daemon starts; before a
 * migration it copies the file to `agent-os.sqlite.before-<version>`. That copy is the only
 * backup: there is no backup service (Phase 2 moves the state off this device).
 */
export class ProjectStateStore extends Context.Service<
  ProjectStateStore,
  {
    // Writes. Each one is one transaction.

    /**
     * The one write path: checks the change against the current rows (invariants 1, 2, 3, 7),
     * updates the tables, and appends one `history` row. After the commit it publishes
     * `ProjectChangeApplied` with that row to `DaemonEvents`; inside `transaction`, it publishes
     * when the outer transaction commits, and a rollback publishes nothing.
     */
    readonly applyChange: (
      project: ProjectId,
      change: Change,
      actor: Actor,
    ) => Effect.Effect<void, ChangeError>
    /**
     * One transaction around several changes, for example a plan (`task.planned` for each task
     * and `task.edge.added` for each edge) or a discarded subtree. `apply` calls inside it join
     * it; any failure rolls back all of it.
     */
    readonly transaction: <A, E, R>(
      body: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | StateError, R>
    /** Applies `task.claimed` for this device if the task is ready (invariant 1, R1 to R5). */
    readonly claim: (
      project: ProjectId,
      task: TaskId,
      ttl: Duration.Input,
    ) => Effect.Effect<Task, TaskAlreadyClaimed | TaskNotClaimable | TaskNotFound | ChangeError>
    /**
     * Moves `lease_until` on. Not a change: no `history` row. Fails with `ClaimLost` when this
     * device no longer holds the claim, so the runner stops.
     */
    readonly extendClaim: (
      project: ProjectId,
      task: TaskId,
      ttl: Duration.Input,
    ) => Effect.Effect<void, ClaimLost | StateError>
    /** Applies `task.released` to each task whose lease has expired (crash recovery). */
    readonly releaseTasksWithExpiredClaims: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<TaskId>, ChangeError>
    /**
     * Applies `task.released` to each `claimed` or `running` task, whatever its lease. Only for
     * daemon start, before any attempt: one daemon runs per home, so each claim then belongs to a
     * daemon that stopped (a crash).
     */
    readonly releaseTasksOfStoppedDaemon: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<TaskId>, ChangeError>

    // Reads.

    readonly requirement: (
      project: ProjectId,
      id: RequirementId,
    ) => Effect.Effect<Requirement, RequirementNotFound | StateError>
    readonly requirements: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<Requirement>, StateError>
    readonly task: (
      project: ProjectId,
      id: TaskId,
    ) => Effect.Effect<Task, TaskNotFound | StateError>
    readonly tasks: (project: ProjectId) => Effect.Effect<ReadonlyArray<Task>, StateError>
    /**
     * The one query the scheduler reads, oldest first: planned tasks whose dependencies are
     * done, that no open discussion blocks (invariant 8), that conflict with no task in flight
     * (R4) and with no older candidate (R5). `task.claimed` checks the same rule.
     */
    readonly readyTasks: (project: ProjectId) => Effect.Effect<ReadonlyArray<Task>, StateError>
    /** The refinement chat of one requirement, oldest first. Unknown requirement: none. */
    readonly messages: (
      project: ProjectId,
      requirement: RequirementId,
    ) => Effect.Effect<ReadonlyArray<RequirementMessage>, StateError>
    readonly openDiscussions: (
      project: ProjectId,
    ) => Effect.Effect<ReadonlyArray<Discussion>, StateError>
    /** The `history` rows about one task, requirement or discussion, oldest first. */
    readonly history: (
      project: ProjectId,
      subject: TaskId | RequirementId | DiscussionId,
    ) => Effect.Effect<ReadonlyArray<HistoryEntry>, StateError>
    /**
     * The Activity screen: a project's `history` rows, newest first, at most `limit`, only rows
     * below `before` when it is set. `nextPageBefore` is the position of the last row when the
     * page is full.
     */
    readonly projectHistory: (
      project: ProjectId,
      page: { readonly before: HistoryPosition | undefined; readonly limit: number },
    ) => Effect.Effect<HistoryPage, StateError>
    /** The `ATTEMPT_CHANGES` in the `history` of all projects since then, oldest first. */
    readonly attemptHistorySince: (
      since: DateTime.Utc,
    ) => Effect.Effect<ReadonlyArray<HistoryEntry>, StateError>
  }
>()("@agent-os/daemon/state/ProjectStateStore") {}
