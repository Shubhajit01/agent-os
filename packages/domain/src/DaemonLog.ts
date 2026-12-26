import { Schema } from "effect"

// The daemon's own log (docs/state.md, `daemon.log`). Sent by `daemon.logs`.

export const DaemonLogLevel = Schema.Literals(["Info", "Warning", "Error"])
export type DaemonLogLevel = typeof DaemonLogLevel.Type

/**
 * One entry of the daemon's log. `at` and `level` are not set for text that the daemon did not
 * write through its logger, such as the last words of a crash.
 */
export const DaemonLogEntry = Schema.Struct({
  at: Schema.optionalKey(Schema.DateTimeUtcFromString),
  level: Schema.optionalKey(DaemonLogLevel),
  message: Schema.String,
  /** More lines, such as the full cause of an error. */
  details: Schema.optionalKey(Schema.String),
})
export type DaemonLogEntry = typeof DaemonLogEntry.Type
