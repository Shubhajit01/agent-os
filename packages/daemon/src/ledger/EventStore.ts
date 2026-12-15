import type { LedgerEvent, ProjectId } from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"
import type { EventConflict, EventStoreError } from "./Errors.ts"

/**
 * Durable, append-only store of a project's events (invariant 5).
 * Port. The adapter is a table in the project's SQLite file (docs/core-state.md).
 * Callers never see SQL or files.
 */
export class EventStore extends Context.Service<
  EventStore,
  {
    /** Makes the store for a project. Safe to run again. */
    readonly init: (project: ProjectId) => Effect.Effect<void, EventStoreError>
    /**
     * Appends one event. Idempotent: the same event again is a no-op;
     * a different event with the same ID or idempotency key fails.
     */
    readonly append: (event: LedgerEvent) => Effect.Effect<void, EventStoreError | EventConflict>
    /** All events of a project in replay order. */
    readonly readAll: (project: ProjectId) => Stream.Stream<LedgerEvent, EventStoreError>
  }
>()("@agent-os/daemon/ledger/EventStore") {}
