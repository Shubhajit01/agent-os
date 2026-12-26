import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

// Step 1-2: install, start
export const DaemonStatus = Schema.Struct({
  /**
   * The CLI compares it with its own version and restarts a daemon of another version. So keep
   * `daemon.status` and this field the same in every version.
   */
  version: Schema.String,
  pid: Schema.Int,
  startedAt: Schema.DateTimeUtcFromString,
  deviceId: Schema.String,
  deviceName: Schema.String,
  home: Schema.String,
})
export type DaemonStatus = typeof DaemonStatus.Type

export const ToolCheck = Schema.Struct({
  name: Schema.String,
  required: Schema.Boolean,
  path: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.String),
})
export type ToolCheck = typeof ToolCheck.Type

/** The daemon's own API (slice 1). The server serves this group until other modules get Layers. */
export class DaemonCoreRpcs extends RpcGroup.make(
  Rpc.make("daemon.status", { success: DaemonStatus }),
  Rpc.make("daemon.shutdown"),
  /**
   * Stops the daemon, then starts a new daemon process from the installed program (an update
   * loads), on the same GUI port. `signInCode` works once on the new process's `POST /session`,
   * so the tab that asked signs in again on its own and reloads.
   */
  Rpc.make("daemon.restartInNewProcess", {
    success: Schema.Struct({ signInCode: Schema.RedactedFromValue(Schema.String) }),
  }),
  Rpc.make("daemon.doctor", { success: Schema.Array(ToolCheck) }),
) {}
