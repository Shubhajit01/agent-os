import type {
  AttemptId,
  Lease,
  ProjectId,
  TaskAlreadyClaimed,
  TaskId,
  TaskNotClaimable,
  TaskNotFound,
} from "@agent-os/domain"
import { Context, type Duration, type Effect } from "effect"
import type { RecordError } from "../ledger/index.ts"

/**
 * Atomic claim with typed conflicts, as a lease with an expiry (invariant 1).
 * Phase 1: heartbeats stay local; only claim and release are durable events.
 */
export class Claims extends Context.Service<
  Claims,
  {
    readonly claim: (
      project: ProjectId,
      task: TaskId,
      ttl: Duration.Input,
    ) => Effect.Effect<Lease, TaskAlreadyClaimed | TaskNotClaimable | TaskNotFound | RecordError>
    readonly heartbeat: (project: ProjectId, attempt: AttemptId) => Effect.Effect<void>
    readonly release: (
      project: ProjectId,
      attempt: AttemptId,
      reason: string,
    ) => Effect.Effect<void, RecordError>
    /** Expires stale leases and records `task.released` with reason `expired` (crash recovery). */
    readonly expireStale: (project: ProjectId) => Effect.Effect<ReadonlyArray<TaskId>, RecordError>
  }
>()("@agent-os/daemon/execution/Claims") {}
