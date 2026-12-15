import type { InvalidEvent, LedgerEvent, ProjectId, TaskFrozen } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { EventStoreError } from "../ledger/index.ts"
import type { ProjectionError, ReplayMismatch } from "./Errors.ts"

/**
 * Builds the read model (projection tables in the project's `state.sqlite`) from events.
 * Deterministic: replay reads only the `events` table, so the same events in the same order
 * always give the same state (invariant 6). Rejects moves that break an invariant.
 * `apply` runs inside the transaction of `EventLog.record`.
 */
export class Projector extends Context.Service<
  Projector,
  {
    readonly apply: (
      event: LedgerEvent,
    ) => Effect.Effect<void, ProjectionError | InvalidEvent | TaskFrozen>
    /** Drops the projection tables and replays every event from the EventStore. */
    readonly rebuild: (project: ProjectId) => Effect.Effect<void, ProjectionError | EventStoreError>
    /**
     * Start-up and CI: `PRAGMA integrity_check`, then compares the projections with a fresh
     * replay. A failed integrity check is a `ProjectionError` (restore a backup); a mismatch
     * is `ReplayMismatch` (`rebuild`).
     */
    readonly verify: (
      project: ProjectId,
    ) => Effect.Effect<void, ReplayMismatch | ProjectionError | EventStoreError>
  }
>()("@agent-os/daemon/state/Projector") {}
