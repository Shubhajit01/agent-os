import { DaemonLogEntry } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

export const DaemonLogRpcs = RpcGroup.make(
  /**
   * The daemon's own log: first every entry still in `daemon.log`, oldest first, in groups, then the
   * new entries as the daemon writes them. The first group comes at once, also when it is empty.
   * The daemon reads the file only while a caller follows. `task.logs` has what an agent did.
   */
  Rpc.make("daemon.logs", {
    success: Schema.Array(DaemonLogEntry),
    error: ApiError,
    stream: true,
  }),
)
