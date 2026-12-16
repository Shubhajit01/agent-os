import { Schema } from "effect"

/** `~/.agent-os/agent-os.sqlite` cannot be opened, read, written or migrated. */
export class StateError extends Schema.TaggedError<StateError>()("StateError", {
  reason: Schema.String,
}) {}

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
