import type { Manifest, ProjectId, SignedEvent } from "@agent-os/domain"
import { Context, type Effect, type Stream } from "effect"
import type { EventConflict, EventStoreError, SyncError } from "./Errors.ts"

/**
 * Durable, append-only store of signed events for one project (invariant 5).
 * Port. The planned adapter writes one file per event on `refs/agent-os/state` (ADR-9a, 9b),
 * which is still an open decision. Callers never see files or refs.
 */
export class EventStore extends Context.Service<
  EventStore,
  {
    /** Writes the manifest once, when a project is made. */
    readonly init: (manifest: Manifest) => Effect.Effect<void, EventStoreError>
    readonly manifest: (project: ProjectId) => Effect.Effect<Manifest, EventStoreError>
    /**
     * Appends one event. Idempotent: the same event again is a no-op;
     * a different event with the same ID or idempotency key fails.
     */
    readonly append: (event: SignedEvent) => Effect.Effect<void, EventStoreError | EventConflict>
    /** All events of a project in replay order (ULID order). */
    readonly readAll: (project: ProjectId) => Stream.Stream<SignedEvent, EventStoreError>
    /** Pushes local events and fetches remote ones (journey step 11). */
    readonly sync: (project: ProjectId) => Effect.Effect<{ readonly fetched: number }, SyncError>
  }
>()("@agent-os/daemon/ledger/EventStore") {}
