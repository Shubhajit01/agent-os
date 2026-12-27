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
 * The agent did not start, or stopped before it answered: not on the PATH, not executable,
 * exited, or no answer within the time limit. `command`: `launchName` of the launch (the ACP
 * command, or the SDK driver). `reason` holds the last lines of its stderr. `install` names
 * the npm package of a known ACP agent, for the CLI's next-step text.
 */
export class AgentStartError extends Schema.TaggedError<AgentStartError>()("AgentStartError", {
  command: Schema.String,
  reason: Schema.String,
  install: Schema.optionalKey(Schema.String),
}) {}

/** The agent answered, but not as its driver expects (bad message, other ACP version, error). */
export class AgentProtocolError extends Schema.TaggedError<AgentProtocolError>()(
  "AgentProtocolError",
  { reason: Schema.String },
) {}

/** The browser sign-in that Agent OS started did not end with a login. */
export class AgentSignInFailed extends Schema.TaggedError<AgentSignInFailed>()(
  "AgentSignInFailed",
  { command: Schema.String, reason: Schema.String },
) {}

/**
 * The agent needs a login (ACP `auth_required`, or the SDK's own auth error). Agent OS
 * never sees the login: the agent's own sign-in opens the browser (`AgentRuntime.signIn`), or the
 * user logs in with the agent's own tool (such as `claude`).
 * `command`: `launchName` of the launch. `methods`: ACP auth method ids; empty for an SDK.
 */
export class AgentAuthRequired extends Schema.TaggedError<AgentAuthRequired>()(
  "AgentAuthRequired",
  { command: Schema.String, methods: Schema.Array(Schema.String) },
) {}

/**
 * The account that the agent is signed in with has reached its usage limit (ACP `Quota exceeded`):
 * a plan limit, or a spend limit. Each prompt fails until it resets. `resetsAt`: absent when the
 * agent does not say it.
 */
export class AgentUsageLimitReached extends Schema.TaggedError<AgentUsageLimitReached>()(
  "AgentUsageLimitReached",
  { reason: Schema.String, resetsAt: Schema.optionalKey(Schema.DateTimeUtcFromString) },
) {}
