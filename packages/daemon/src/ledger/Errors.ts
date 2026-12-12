import { Schema } from "effect"

export class SignatureInvalid extends Schema.TaggedError<SignatureInvalid>()("SignatureInvalid", {
  eventId: Schema.String,
  keyId: Schema.String,
}) {}

export class UnknownKey extends Schema.TaggedError<UnknownKey>()("UnknownKey", {
  keyId: Schema.String,
}) {}

export class KeyStoreError extends Schema.TaggedError<KeyStoreError>()("KeyStoreError", {
  reason: Schema.String,
}) {}

export class EventStoreError extends Schema.TaggedError<EventStoreError>()("EventStoreError", {
  reason: Schema.String,
}) {}

/** A different event already uses this ID or idempotency key. Same content is not an error. */
export class EventConflict extends Schema.TaggedError<EventConflict>()("EventConflict", {
  eventId: Schema.String,
  idempotencyKey: Schema.String,
}) {}

export class SyncError extends Schema.TaggedError<SyncError>()("SyncError", {
  reason: Schema.String,
}) {}
