import type { ProjectId, ProjectNotFound, Task } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ForgeAccessError, ForgeApiError } from "../forge/index.ts"
import type { ChangeError, StateError } from "../state/index.ts"

/** What one `syncPullRequests` did, for the log and the tests. */
export interface PullRequestSyncReport {
  /** Verified tasks that now have a PR (opened, or found by branch): `pr.linked`. */
  readonly linkedPullRequests: number
  /** Mergeable PRs that the PullRequestSync merged (`review.merge` is `auto`). */
  readonly mergedPullRequests: number
  /** Merged PRs applied as `task.done`, by the PullRequestSync or by a person. */
  readonly completedTasks: number
  /** PRs behind the base branch with no conflict that the forge updated (R5). */
  readonly updatedPullRequestBranches: number
  /** Tasks sent back to the agent: `task.rework.needed`. */
  readonly tasksSentBackToAgent: number
  /** Tasks failed: a PR closed with no merge, or a rework need after `MAX_REWORK_ROUNDS`. */
  readonly failedTasks: number
  /** PRs of discarded tasks that the PullRequestSync closed, or found closed: `pr.closed`. */
  readonly closedPullRequests: number
}

/**
 * Brings the Core state and the forge in line, driven by task status (no outbox).
 * docs/review.md. Each round of the scheduler's project run machine calls it first, then starts
 * ready tasks: at start-up, on a wake and every `review.pollSeconds`.
 * - A task `verified`: find a PR on its branch `agent-os/<task>`, open one only if there is
 *   none, then apply `pr.linked`. So a crash never makes a second PR (invariant 9).
 * - A task `in_review`: read its `PullRequestFacts`. Merged: `task.done`. Closed: `task.failed`.
 *   Open: `mergeProblems` says what to do: merge (squash, delete the branch), update the PR
 *   branch, send the task back to the agent, or wait.
 * - A task `discarded` with a PR not closed yet (slice 8): close the PR with a comment if it is
 *   still open, delete the local branch, and apply `pr.closed`.
 * No round runs while the project is paused.
 */
export class PullRequestSync extends Context.Service<
  PullRequestSync,
  {
    readonly syncPullRequestsOfProject: (
      project: ProjectId,
    ) => Effect.Effect<
      PullRequestSyncReport,
      ProjectNotFound | ForgeApiError | ForgeAccessError | ChangeError | StateError
    >
    /**
     * Each attempt calls it before its agent starts. When a person closed the PR, the task failed and
     * the user retried it, the PR opens again: one task keeps one PR, and the forge sees the agent's
     * push. An attempt never starts when this fails, because it would end with a closed PR.
     */
    readonly reopenPullRequestOfRetriedTask: (
      project: ProjectId,
      task: Task,
    ) => Effect.Effect<void, ProjectNotFound | ForgeApiError | ForgeAccessError | StateError>
  }
>()("@agent-os/daemon/execution/PullRequestSync") {}
