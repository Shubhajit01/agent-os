import { Schema } from "effect"
import { Actor } from "./Actor.ts"
import { RepoPath } from "./Contract.ts"
import { DeviceId, DiscussionId, RequirementId, TaskId } from "./Ids.ts"
import {
  RequirementMessageRole,
  RequirementMessageText,
  RequirementText,
  RequirementVersion,
  StructuredRequirement,
} from "./Requirement.ts"
import { PullRequestText, ReworkReason } from "./Review.ts"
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
  def("requirement.created", { requirement: RequirementId, text: RequirementText }),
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
  /** One row of the `edges` table: `from` waits for `to`. Refused if it makes a cycle. */
  def("task.edge.added", { from: TaskId, to: TaskId }),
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
  /** Back to `planned` and the claim cleared: the lease expired, or the attempt gave up. */
  def("task.released", { task: TaskId, note: Schema.optionalKey(Schema.String) }),
  // Result
  /** Stores the PR text that the Reconciler opens the PR with. */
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
   * The Reconciler sends the task back to the agent: `in_review` to `planned`. The PR and the
   * branch stay; the next attempt resumes the branch. At most `MAX_REWORK_ROUNDS` times.
   */
  def("task.rework.needed", { task: TaskId, reason: ReworkReason, details: Schema.String }),
  /**
   * A change to a requirement (now: a new requirement) drops this task (slice 8, clean up and
   * adjust the DAG). Applied to each task of the
   * subtree in one transaction. The branch, commits and PR stay; the row keeps their refs.
   */
  def("task.discarded", { task: TaskId, version: RequirementVersion }),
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
