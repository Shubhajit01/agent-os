import type { ProjectId } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ForgeApiError } from "../forge/index.ts"
import type { ChangeError } from "../state/index.ts"

export interface ReconcileReport {
  /** Verified tasks with no PR that now have one (opened, or found by branch). */
  readonly linkedPullRequests: number
  /** Merged PRs applied as `task.done` (journey step 9). */
  readonly completedTasks: number
}

/**
 * Brings the Core state and the forge in line, driven by task status (no outbox): on start-up,
 * after each change and on a timer.
 * - A task `verified` with no PR: find a PR on its branch `agent-os/<task>`, open one only if there is none,
 *   then apply `pr.linked`. So a crash never makes a second PR (invariant 9).
 * - A task `in_review` whose PR is merged: apply `task.done`.
 */
export class Reconciler extends Context.Service<
  Reconciler,
  {
    readonly reconcile: (
      project: ProjectId,
    ) => Effect.Effect<ReconcileReport, ForgeApiError | ChangeError>
  }
>()("@agent-os/daemon/execution/Reconciler") {}
