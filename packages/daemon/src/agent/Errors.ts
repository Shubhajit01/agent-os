import { Schema } from "effect"

export class AgentNotFound extends Schema.TaggedError<AgentNotFound>()("AgentNotFound", {
  agent: Schema.String,
}) {}

export class AgentStartError extends Schema.TaggedError<AgentStartError>()("AgentStartError", {
  command: Schema.String,
  reason: Schema.String,
}) {}

export class AgentProtocolError extends Schema.TaggedError<AgentProtocolError>()(
  "AgentProtocolError",
  { reason: Schema.String },
) {}
