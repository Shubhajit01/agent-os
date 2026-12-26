import { DaemonLogRpcs, toApiError } from "@agent-os/protocol"
import { Effect, Stream } from "effect"
import { DaemonLog } from "./DaemonLog.ts"

/** Handler for `daemon.logs`. Transport-free. */
export const DaemonLogHandlersLive = DaemonLogRpcs.toLayer(
  Effect.map(DaemonLog, (log) => ({
    "daemon.logs": () => log.follow.pipe(Stream.mapError((error) => toApiError(error, "values"))),
  })),
)
