import { Schema } from "effect"

/** `~/.agent-os/agent-os.sqlite` cannot be opened, read, written or migrated. */
export class StateError extends Schema.TaggedError<StateError>()("StateError", {
  reason: Schema.String,
}) {}
