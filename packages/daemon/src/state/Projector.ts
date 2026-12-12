import type { InvalidEvent, ProjectId, SignedEvent, TaskFrozen } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { EventStoreError } from "../ledger/Errors.ts"
import type { ProjectionError, ReplayMismatch } from "./Errors.ts"

/**
 * Builds the read model (`cache.sqlite`) from events. Deterministic: the same events in the
 * same order always give the same state (invariant 6). Rejects moves that break an invariant.
 */
export class Projector extends Context.Service<
  Projector,
  {
    readonly apply: (
      event: SignedEvent,
    ) => Effect.Effect<void, ProjectionError | InvalidEvent | TaskFrozen>
    /** Drops the cache and replays every event from the EventStore. */
    readonly rebuild: (project: ProjectId) => Effect.Effect<void, ProjectionError | EventStoreError>
    /** Compares the cache with a fresh replay (start-up and CI). */
    readonly verify: (
      project: ProjectId,
    ) => Effect.Effect<void, ReplayMismatch | ProjectionError | EventStoreError>
  }
>()("@agent-os/daemon/state/Projector") {}
