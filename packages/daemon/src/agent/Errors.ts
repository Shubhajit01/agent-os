import { Schema } from "effect"

/** No agent with this name, or (for `default`) no agent at all. */
export class AgentNotFound extends Schema.TaggedError<AgentNotFound>()("AgentNotFound", {
  agent: Schema.String,
}) {}

/** `agent add` with a name that is taken. Nothing is written. */
export class AgentAlreadyExists extends Schema.TaggedError<AgentAlreadyExists>()(
  "AgentAlreadyExists",
  { agent: Schema.String },
) {}

/**
 * The adapter did not start, or stopped before it answered: not on the PATH, not executable,
 * exited, or no answer within the time limit. `reason` holds the last lines of its stderr.
 * `install` names the npm package of a known agent, for the CLI's next-step text.
 */
export class AgentStartError extends Schema.TaggedError<AgentStartError>()("AgentStartError", {
  command: Schema.String,
  reason: Schema.String,
  install: Schema.optionalKey(Schema.String),
}) {}

/** The adapter answered, but not as ACP 1 expects (bad message, other version, JSON-RPC error). */
export class AgentProtocolError extends Schema.TaggedError<AgentProtocolError>()(
  "AgentProtocolError",
  { reason: Schema.String },
) {}

/**
 * The agent needs a login before it can open a session (ACP `auth_required`). Agent OS never
 * logs in for the user: the CLI says to log in with the agent's own tool (such as `claude`).
 */
export class AgentAuthRequired extends Schema.TaggedError<AgentAuthRequired>()(
  "AgentAuthRequired",
  { command: Schema.String, methods: Schema.Array(Schema.String) },
) {}
