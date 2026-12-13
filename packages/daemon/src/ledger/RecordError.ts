import type { InvalidEvent } from "@agent-os/domain"
import type { EventConflict, EventStoreError, KeyStoreError } from "./Errors.ts"

/** Everything that can fail when the Core records an event. */
export type RecordError = InvalidEvent | KeyStoreError | EventStoreError | EventConflict
