import type { ProjectId } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { ForgeApiError } from "../forge/index.ts"
import type { RecordError } from "../ledger/index.ts"

export interface ReconcileReport {
  /** PRs found on the forge that the log did not know (crash after the forge call). */
  readonly adoptedPullRequests: number
  /** Merged PRs recorded as `task.done` (journey step 9). */
  readonly completedTasks: number
}

/**
 * Compares the log with the forge on start-up and on a timer, and writes missing events.
 * Never makes a forge call that could duplicate a side effect (invariant 9).
 */
export class Reconciler extends Context.Service<
  Reconciler,
  {
    readonly reconcile: (
      project: ProjectId,
    ) => Effect.Effect<ReconcileReport, ForgeApiError | RecordError>
  }
>()("@agent-os/daemon/execution/Reconciler") {}
