import { Schema } from "effect"

export class EventStoreError extends Schema.TaggedError<EventStoreError>()("EventStoreError", {
  reason: Schema.String,
}) {}

/** A different event already uses this ID or idempotency key. Same content is not an error. */
export class EventConflict extends Schema.TaggedError<EventConflict>()("EventConflict", {
  eventId: Schema.String,
  idempotencyKey: Schema.String,
}) {}
