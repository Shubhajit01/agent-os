import { Schema } from "effect"
import { Contract, RepoPath } from "./Contract.ts"
import { DeviceId, RequirementId, TaskId } from "./Ids.ts"
import { FinalRequirementStatus, type Requirement, RequirementVersion } from "./Requirement.ts"
import { PullRequestText } from "./Review.ts"
import { TaskNumber } from "./WorkNumbers.ts"

/**
 * Task lifecycle: the `status` column of the `tasks` table. Each move is one `Change`
 * (`claimed` -> `running` is `task.started`).
 * `ready` is not stored: a task is ready when it is `planned`, all its dependencies are
 * `done`, no open discussion names it (invariant 8), and no task in flight or older ready task
 * conflicts with it (R4, R5 in docs/execution.md).
 * The status says why a task ended, so there is no separate reason enum:
 * `done`, `failed` and `discarded` are final (invariant 7). Only the user moves a task out of one:
 * `task.retried` makes a `failed` task `planned` again.
 */
export const TaskStatus = Schema.Literals([
  "planned",
  "claimed",
  "running",
  "verified",
  "in_review", // a PR is open
  "done",
  "failed",
  "discarded",
])
export type TaskStatus = typeof TaskStatus.Type

/** The final statuses: the system never changes a task in one of them again (invariant 7). */
export const FinalTaskStatus = TaskStatus.pick(["done", "failed", "discarded"])

/**
 * The final statuses without a result: a task in one of them never provides its contracts, so a
 * task that waits for it waits until the user retries it (`task.retried`, only `failed`) or a change
 * of its requirement provides them again.
 */
export const UnsuccessfulTaskStatus = TaskStatus.pick(["failed", "discarded"])

/** The statuses that hold a claim (invariant 1): `claimedBy` and `leaseUntil` are set. */
export const ClaimedTaskStatus = TaskStatus.pick(["claimed", "running"])

/**
 * How hard the planner says a task is. One file and clear steps is `small`; a new contract, many
 * files or a design choice is `hard`.
 */
export const TaskComplexity = Schema.Literals(["small", "usual", "hard"])
export type TaskComplexity = typeof TaskComplexity.Type

/**
 * What the planner writes for one task (payload of `task.planned`): the work, and the facts
 * from which code derives the task graph (docs/planning.md). Edges are never written by the
 * agent: `TaskGraph.derive` makes them from `provides` and `needs`.
 */
export const TaskSpec = Schema.Struct({
  title: Schema.NonEmptyString,
  instructions: Schema.String,
  acceptanceCriteria: Schema.Array(Schema.String),
  /** New contracts that this task creates. At most one provider per contract (V1). */
  provides: Schema.Array(Contract),
  /** New contracts from other tasks that this task uses: each one gives an edge. */
  needs: Schema.Array(Contract),
  /** Contracts on `main` that this task uses. Not checked; only for conflicts. */
  uses: Schema.Array(Contract),
  /** Contracts on `main` that this task changes, renames or deletes. Only for conflicts. */
  alters: Schema.Array(Contract),
  /** The write footprint: paths the task creates, changes, renames (both paths) or deletes. */
  writes: Schema.Array(RepoPath),
  /** How hard the work is; the model router starts from it (`chooseModelTier`). Absent: `usual`. */
  complexity: Schema.optionalKey(TaskComplexity),
})
export type TaskSpec = typeof TaskSpec.Type

/** The PR of a task: the `pr_number` and `pr_url` columns. One task, one PR (invariant 4). */
export const TaskPr = Schema.Struct({
  number: Schema.Int,
  url: Schema.String,
  /** When the PullRequestSync closed the PR of a discarded task (`pr.closed`). */
  closedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
})
export type TaskPr = typeof TaskPr.Type

/**
 * One row of the `tasks` table. The claim, the PR link and the end note are columns of the
 * row, not tables of their own.
 */
export const Task = Schema.Struct({
  id: TaskId,
  number: TaskNumber,
  requirementId: RequirementId,
  requirementVersion: RequirementVersion, // invariant 3: one version of one requirement
  parent: Schema.optionalKey(TaskId),
  /** From the `edges` table. */
  dependsOn: Schema.Array(TaskId),
  spec: TaskSpec,
  status: TaskStatus,
  /** The claim (invariant 1): set while `claimed` or `running`, cleared on release. */
  claimedBy: Schema.optionalKey(DeviceId),
  leaseUntil: Schema.optionalKey(Schema.DateTimeUtcFromString),
  /** How many times the task was claimed. All attempts use one branch: `agent-os/<task>`. */
  attempts: Schema.Int,
  /** The value of `attempts` when the user last retried the failed task; 0 when they never did. */
  attemptsBeforeLastRetry: Schema.Int,
  /** How many attempts failed with an error of the agent (`task.attempt.failed`) since the last retry. */
  failedAttempts: Schema.Int,
  pr: Schema.optionalKey(TaskPr),
  /** The PR text from the last `task.verified`. */
  pullRequestText: Schema.optionalKey(PullRequestText),
  /** How often the PullRequestSync sent the task back to the agent, from the last retry on. */
  reworkRounds: Schema.Int,
  /** Why the task ended or was released, for people. */
  note: Schema.optionalKey(Schema.String),
})
export type Task = typeof Task.Type

const { instructions: _longTextForTheAgent, ...specFieldsInList } = TaskSpec.fields

/**
 * A task in a list (`task.list`): without the instructions for the agent, which no list shows and
 * which are most of a task's size. A `Task` is one too.
 */
export const TaskInList = Schema.Struct({ ...Task.fields, spec: Schema.Struct(specFieldsInList) })
export type TaskInList = typeof TaskInList.Type

const requirementHasEnded = Schema.is(FinalRequirementStatus)

/**
 * Whether to offer the user a retry (`task.retried`): the task failed, and its requirement was not
 * replaced or cancelled. The store also refuses one when another task provides its contracts now.
 */
export const taskCanBeRetried = (
  task: Pick<Task, "status">,
  requirement: Pick<Requirement, "status">,
): boolean => task.status === "failed" && !requirementHasEnded(requirement.status)
