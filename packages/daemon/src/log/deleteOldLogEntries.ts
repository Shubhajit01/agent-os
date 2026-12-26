import { Duration, Effect, Schedule } from "effect"
import { Settings } from "../settings/index.ts"
import { DaemonLog } from "./DaemonLog.ts"

const deleteLogEntriesTheUserDoesNotKeep = Effect.gen(function* () {
  const settings = yield* (yield* Settings).get
  const log = yield* DaemonLog
  yield* log.deleteEntriesOlderThan(Duration.minutes(settings["log.keptForMinutes"]))
}).pipe(Effect.catch((error) => Effect.logWarning("Old log lines were not deleted", error)))

/** Deletes the log entries older than the setting `log.keptForMinutes`, now and then each minute. */
export const deleteOldLogEntriesEachMinute = deleteLogEntriesTheUserDoesNotKeep.pipe(
  Effect.repeat(Schedule.spaced("1 minute")),
)
