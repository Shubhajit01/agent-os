import type { InvalidEvent, TaskFrozen } from "@agent-os/domain"
import type { EventConflict, EventStoreError } from "./Errors.ts"

/**
 * Everything that can fail when the Core records an event. The projections are updated in the
 * same transaction, so a move that breaks an invariant (`TaskFrozen`) fails the record too; a
 * projection that cannot be written is an `EventStoreError`.
 */
export type RecordError = InvalidEvent | TaskFrozen | EventStoreError | EventConflict
