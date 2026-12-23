import { Schema } from "effect"

/** `~/.agent-os/agent-os.sqlite` cannot be opened, read, written or migrated. */
export class StateError extends Schema.TaggedError<StateError>()("StateError", {
  reason: Schema.String,
}) {}

/**
 * A newer agent-os migrated the database, and this older one does not know its last migrations.
 * Neither the daemon nor the CLI opens it, so old code never reads new tables.
 */
export class DatabaseFromNewerAgentOs extends Schema.TaggedError<DatabaseFromNewerAgentOs>()(
  "DatabaseFromNewerAgentOs",
  {
    /** The last migration in the file. */
    databaseMigration: Schema.Int,
    /** The last migration that this agent-os knows. */
    knownMigration: Schema.Int,
  },
) {
  override get message() {
    return [
      `A newer agent-os changed the database (migration ${this.databaseMigration}; this agent-os knows up to ${this.knownMigration}). Nothing was changed.`,
      "Install the newer agent-os again.",
      `Or, to go back to this agent-os: stop the daemon, replace agent-os.sqlite with agent-os.sqlite.before-<n> (the smallest n above ${this.knownMigration}), and remove agent-os.sqlite-wal and agent-os.sqlite-shm. All changes made after that copy are lost. If no such copy exists, you cannot go back.`,
    ].join("\n")
  }
}

/**
 * A failure in words: its `reason` when that is text, else its `message`, else the value as text.
 * Never holds more than the failure gives (so never a secret that it does not hold).
 */
export const errorText = (e: unknown): string => {
  if (typeof e === "object" && e !== null) {
    if ("reason" in e && typeof e.reason === "string") return e.reason
    if ("message" in e && typeof e.message === "string" && e.message !== "") return e.message
  }
  return String(e)
}

/** Any failure of the state database as `StateError` (a `StateError` stays as it is). */
export const stateError = (e: unknown): StateError =>
  e instanceof StateError ? e : new StateError({ reason: errorText(e) })
