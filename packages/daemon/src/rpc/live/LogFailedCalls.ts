import { ApiError } from "@agent-os/protocol"
import { Cause, Effect, Layer, Option } from "effect"
import { RpcMiddleware } from "effect/rpc"

/**
 * A server group with this middleware (`group.middleware(LogFailedCalls)`) writes each failed call to
 * the daemon's log. It is on the server only: a client does not see it.
 */
export class LogFailedCalls extends RpcMiddleware.Service<LogFailedCalls>()(
  "@agent-os/daemon/rpc/LogFailedCalls",
) {}

/** Answers, not failures: a screen asks for the forge at each load, also when there is none. */
const EXPECTED_ERROR_CODES: ReadonlySet<string> = new Set(["ForgeNotConnected"])

const logFailedCall = (call: string, cause: Cause.Cause<unknown>) => {
  if (Cause.hasInterruptsOnly(cause)) return Effect.void
  const error = Option.getOrUndefined(Cause.findErrorOption(cause))
  if (!(error instanceof ApiError)) return Effect.logError(`${call} failed`, cause)
  if (EXPECTED_ERROR_CODES.has(error.code)) return Effect.void
  return Effect.logWarning(`${call} failed`, `${error.code}: ${error.message}`)
}

export const LogFailedCallsLive = Layer.succeed(LogFailedCalls, (call, { rpc }) =>
  Effect.tapCause(call, (cause) => logFailedCall(rpc._tag, cause)),
)
