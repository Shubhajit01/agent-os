import type { EventBody, EventId, InvalidEvent, ProjectId, SignedEvent } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { EventConflict, EventStoreError, KeyStoreError } from "./Errors.ts"

export interface RecordOptions {
  readonly project: ProjectId
  readonly subject: string
  readonly idempotencyKey: string
  readonly correlationId?: string
  readonly causationId?: EventId
}

/**
 * Application entry to the ledger. Every state change in the Core goes through `record`:
 * fill the header, validate, sign, append to the EventStore, then apply to the projections.
 */
export class EventLog extends Context.Service<
  EventLog,
  {
    readonly record: (
      body: EventBody,
      options: RecordOptions,
    ) => Effect.Effect<SignedEvent, InvalidEvent | KeyStoreError | EventStoreError | EventConflict>
  }
>()("@agent-os/daemon/ledger/EventLog") {}
