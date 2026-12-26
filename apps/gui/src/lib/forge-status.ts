import type { ForgeStatus } from "@agent-os/domain"
import { Effect } from "effect"
import type { DaemonClient } from "./daemon-client.ts"
import { daemonErrorCodeIs } from "./daemon-error-code.ts"

/**
 * `forge.status`, or `undefined` when no forge is connected (`ForgeNotConnected`). Any other
 * failure stays a failure, so a broken forge never reads as "no forge".
 */
export const forgeStatusOrNone = (
  daemon: DaemonClient,
): Effect.Effect<ForgeStatus | undefined, unknown> =>
  daemon["forge.status"]().pipe(
    Effect.catchIf(
      (error) => daemonErrorCodeIs(error, "ForgeNotConnected"),
      () => Effect.succeed(undefined),
    ),
  )
