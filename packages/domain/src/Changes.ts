import { Schema } from "effect"
import { Actor } from "./Actor.ts"
import { RepoPath } from "./Contract.ts"
import { DeviceId, DiscussionId, RequirementId, TaskId } from "./Ids.ts"
import { AgentEffortLimit, AgentModelChoice } from "./ModelRouting.ts"
import {
  RequirementMessageRole,
  RequirementMessageText,
  RequirementName,
  RequirementText,
  RequirementVersion,
  StructuredRequirement,
} from "./Requirement.ts"
import { PullRequestText, ReworkRequest } from "./Review.ts"
import { TaskSpec } from "./Task.ts"

/**
 * The Core state is plain tables in `~/.agent-os/agent-os.sqlite` (docs/state.md). Every
 * change to them is one `Change`: the closed set of things the Core can do. `ProjectStateStore.apply`
 * writes it to the tables and to `history` in one transaction.
 * Each change type has one schema: it gives the runtime check, the TS type and the JSON Schema.
 * Payloads are a first cut; they change with the ACP traces and the evals.
 */

const def = <const T extends string, P extends Schema.Struct.Fields>(type: T, payload: P) =>
  Schema.Struct({ type: Schema.Literal(type), payload: Schema.Struct(payload) })

/** The closed set of changes. A task is never deleted: it is set to `discarded`. */
export const Change = Schema.Union([
  // Requirement
  /**
   * A new draft. With `replaces`, it replaces that requirement when it is locked (slice 8). With
   * `effortLimit` or `modelChoice`, the draft starts with that highest reasoning effort or model.
   */
  def("requirement.created", {
    requirement: RequirementId,
    text: RequirementText,
    replaces: Schema.optionalKey(RequirementId),
    effortLimit: Schema.optionalKey(AgentEffortLimit),
    modelChoice: Schema.optionalKey(AgentModelChoice),
  }),
  /** One chat message (draft only). The Store gives `seq` and `at`. */
  def("requirement.message", {
    requirement: RequirementId,
    role: RequirementMessageRole,
    text: RequirementMessageText,
  }),
  /** The latest structured form (draft only); it replaces the one before. */
  def("requirement.shaped", { requirement: RequirementId, structured: StructuredRequirement }),
  /** Draft with a structured form only. After it, the requirement never changes. */
  def("requirement.locked", { requirement: RequirementId }),
  /**
   * `by` replaced `requirement` (slice 8): status `replaced`, final. Only when `by` is locked and
   * replaces it, and `requirement` has no unfinished task left (discard them first, in the same
   * transaction).
   */
  def("requirement.replaced", { requirement: RequirementId, by: RequirementId }),
  /** The user cancelled it: status `cancelled`, final. Only with no unfinished task left. */
  def("requirement.cancelled", { requirement: RequirementId }),
  /** The user discarded a draft: status `discarded`, final. Draft only. */
  def("requirement.discarded", { requirement: RequirementId }),
  /** The user gave it another name, at any status. Nothing else of the requirement changes. */
  def("requirement.renamed", { requirement: RequirementId, name: RequirementName }),
  /**
   * The user chose the highest reasoning effort for it, at any status; no `effortLimit`: the agent's
   * limit again. A session that runs keeps its effort; the next one uses the new limit.
   */
  def("requirement.effortLimit.changed", {
    requirement: RequirementId,
    effortLimit: Schema.optionalKey(AgentEffortLimit),
  }),
  /**
   * The user chose the model for it, at any status; no `modelChoice`: the agent's model setting
   * again. A session that runs keeps its model; the next one uses the new choice.
   */
  def("requirement.modelChoice.changed", {
    requirement: RequirementId,
    modelChoice: Schema.optionalKey(AgentModelChoice),
  }),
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
    spec: TaskSpec,
  }),
  /**
   * At Careful, in the plan's transaction: the requirement becomes `waiting_for_approval`, and
   * none of its tasks is ready until `requirement.plan.approved`. Only when it is `planned` and
   * no task of it has started.
   */
  def("requirement.plan.approval.asked", { requirement: RequirementId }),
  /** The user approved the plan: the requirement is `planned` again. Only when it waits. */
  def("requirement.plan.approved", { requirement: RequirementId }),
  /** One row of the `edges` table: `from` waits for `to`. Refused if it makes a cycle. */
  def("task.edge.added", { from: TaskId, to: TaskId }),
  /**
   * `from` no longer waits for the failed or discarded task `to`: the plan of the replacement
   * provides the contract again, and `from` waits for that task (slice 8, V8). Only when `to` is
   * failed or discarded.
   */
  def("task.edge.removed", { from: TaskId, to: TaskId }),
  // Execution
  /** Sets `claimed_by` and `lease_until`, and adds 1 to `attempts`. */
  def("task.claimed", {
    task: TaskId,
    holder: DeviceId,
    leaseUntil: Schema.DateTimeUtcFromString,
  }),
  /** The agent session of this attempt is open: `claimed` -> `running`. */
  def("task.started", { task: TaskId, attempt: Schema.Int }),
  /**
   * The diff wrote paths outside `spec.writes` that no task in flight writes or alters
   * (docs/execution.md, D11). Adds them to `spec.writes`; only while `running`.
   */
  def("task.footprint.grown", { task: TaskId, paths: Schema.NonEmptyArray(RepoPath) }),
  /**
   * The agent did not start or broke off. Back to `planned` with the claim cleared, and 1 more in
   * `failedAttempts`.
   */
  def("task.attempt.failed", { task: TaskId, note: Schema.String }),
  /**
   * Back to `planned` and the claim cleared, through no fault of the agent: the lease expired, the
   * user paused, the daemon stopped, or the device has a problem.
   */
  def("task.released", { task: TaskId, note: Schema.optionalKey(Schema.String) }),
  // Result
  /** Stores the PR text that the PullRequestSync opens the PR with. */
  def("task.verified", { task: TaskId, pullRequest: PullRequestText }),
  /** Sets `pr_number` and `pr_url`; status `in_review`. Found again by branch after a crash. */
  def("pr.linked", { task: TaskId, pr: Schema.Int, url: Schema.String }),
  def("task.done", {
    task: TaskId,
    result: Schema.Union([
      Schema.Struct({ kind: Schema.Literal("merged"), commit: Schema.String }),
      Schema.Struct({ kind: Schema.Literal("no-change"), note: Schema.String }),
    ]),
  }),
  def("task.failed", { task: TaskId, note: Schema.String }),
  /**
   * The user tries a failed task again: `failed` to `planned`. The branch and the PR stay, and the
   * limits of attempts and rework rounds start again. Refused when its requirement ended, or when
   * another task provides one of its contracts now.
   */
  def("task.retried", { task: TaskId }),
  /**
   * The PullRequestSync sends the task back to the agent: `in_review` to `planned`. The PR and the
   * branch stay; the next attempt resumes the branch. At most `MAX_REWORK_ROUNDS` times.
   */
  def("task.rework.needed", { task: TaskId, ...ReworkRequest.fields }),
  /**
   * The task's requirement was replaced or cancelled (slice 8): any unfinished status to
   * `discarded`, and the claim is cleared. The branch and commits stay; the row keeps the PR link.
   */
  def("task.discarded", { task: TaskId }),
  /**
   * The PullRequestSync closed the open PR of a discarded task. Sets `pr.closedAt`; the status stays
   * `discarded`. It records the forge, not the task.
   */
  def("pr.closed", { task: TaskId }),
])
export type Change = typeof Change.Type

/**
 * One row of the append-only `history` table: who changed what, and when. `subject` is the
 * task, requirement or discussion the change is about. It is a record
 * for people, not a source of state: the tables are.
 */
export const HistoryEntry = Schema.Struct({
  subject: Schema.Union([TaskId, RequirementId, DiscussionId]),
  at: Schema.DateTimeUtcFromString,
  actor: Actor,
  change: Change,
})
export type HistoryEntry = typeof HistoryEntry.Type

/**
 * Where a `history` row is in the table: its `seq`, which only grows. A page of history ends at a
 * position, and the next page starts below it, so rows written at the same time are never lost.
 */
export const HistoryPosition = Schema.Int.pipe(Schema.brand("HistoryPosition"))
export type HistoryPosition = typeof HistoryPosition.Type

/** One page of a project's history, newest first. */
export const HistoryPage = Schema.Struct({
  entries: Schema.Array(HistoryEntry),
  /** Pass it as `before` to get the next, older page. Not set on the last page. */
  nextPageBefore: Schema.optionalKey(HistoryPosition),
})
export type HistoryPage = typeof HistoryPage.Type
