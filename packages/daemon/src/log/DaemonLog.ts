import type { DaemonLogEntry } from "@agent-os/domain"
import { Context, type Duration, type Effect, Schema, type Stream } from "effect"

export class DaemonLogNotReadable extends Schema.TaggedError<DaemonLogNotReadable>()(
  "DaemonLogNotReadable",
  { reason: Schema.String },
) {}

/**
 * The daemon's own log. The file is the source of truth: the daemon writes to it, and what the GUI
 * shows is read from it. Live Layer: `DaemonLogFile`.
 */
export class DaemonLog extends Context.Service<
  DaemonLog,
  {
    /** Adds text that ends with a line break. A failed write is dropped: there is no place to report it. */
    readonly append: (text: string) => Effect.Effect<void>
    /**
     * Every entry that the log still has, oldest first, in groups, then new entries as they are
     * written. The first group comes at once, also when it is empty.
     */
    readonly follow: Stream.Stream<ReadonlyArray<DaemonLogEntry>, DaemonLogNotReadable>
    /** Deletes the entries that are older than `age`. A follower loses and repeats nothing. */
    readonly deleteEntriesOlderThan: (
      age: Duration.Duration,
    ) => Effect.Effect<void, DaemonLogNotReadable>
  }
>()("@agent-os/daemon/log/DaemonLog") {}
