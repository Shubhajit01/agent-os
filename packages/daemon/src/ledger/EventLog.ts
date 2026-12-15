import type { EventBody, EventId, LedgerEvent, ProjectId } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { EventStoreError } from "./Errors.ts"
import type { RecordError } from "./RecordError.ts"

export interface RecordOptions {
  readonly project: ProjectId
  readonly subject: string
  readonly idempotencyKey: string
  readonly correlationId?: string
  readonly causationId?: EventId
}

/**
 * Application entry to the Core state log. Every state change in the Core goes through
 * `record`: fill the header, validate, append to the `EventStore`, and apply to the
 * projections, in one SQLite transaction (docs/core-state.md).
 */
export class EventLog extends Context.Service<
  EventLog,
  {
    readonly record: (
      body: EventBody,
      options: RecordOptions,
    ) => Effect.Effect<LedgerEvent, RecordError>
    /**
     * One transaction around several writes: events, and the outbox rows that go with them,
     * for example `record(task.verified)` with `Outbox.enqueue(OpenPullRequest)`. `record`
     * and `Outbox.enqueue` inside it join it; any failure rolls back all of it.
     */
    readonly transaction: <A, E, R>(
      project: ProjectId,
      body: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | EventStoreError, R>
  }
>()("@agent-os/daemon/ledger/EventLog") {}
