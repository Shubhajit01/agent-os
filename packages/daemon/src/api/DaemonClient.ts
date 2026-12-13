import type { ForgeStatus } from "@agent-os/domain"
import type { ApiError, DaemonStatus, ForgeTarget, ToolCheck } from "@agent-os/protocol"
import { Context, type Effect, Schema } from "effect"

/** No daemon answers on the socket. `agent-os daemon start` fixes it. */
export class DaemonNotRunning extends Schema.TaggedError<DaemonNotRunning>()("DaemonNotRunning", {
  socketPath: Schema.String,
}) {}

/** A daemon answers on the socket, but the call failed (bad frame, closed early, timeout). */
export class DaemonUnreachable extends Schema.TaggedError<DaemonUnreachable>()(
  "DaemonUnreachable",
  { socketPath: Schema.String, message: Schema.String },
) {}

export type DaemonCallError = DaemonNotRunning | DaemonUnreachable

/**
 * The CLI's view of the local daemon, over `<home>/daemon.sock`. Journey steps 2 and 11.
 * Layers are named by transport: `DaemonClientUnixSocket` (Unix socket, CLI) now;
 * `DaemonClientWebSocket` (local GUI) and `DaemonClientWebRtc` (Phase 2) later.
 */
export class DaemonClient extends Context.Service<
  DaemonClient,
  {
    /** True when a daemon answers on the socket. Never fails. */
    readonly isRunning: Effect.Effect<boolean>
    readonly status: Effect.Effect<DaemonStatus, DaemonCallError>
    readonly doctor: Effect.Effect<ReadonlyArray<ToolCheck>, DaemonCallError>
    /** Asks the daemon to stop and waits until the socket no longer answers. */
    readonly shutdown: Effect.Effect<void, DaemonCallError>
    /**
     * Connects the device to a forge (slice 2). `ApiError` carries the daemon error tag as
     * `code`. Managed setup can pull an image, so its time limit is long.
     */
    readonly forgeSetup: (input: {
      readonly provider: "gitea"
      readonly target: ForgeTarget
    }) => Effect.Effect<ForgeStatus, DaemonCallError | ApiError>
    readonly forgeStatus: Effect.Effect<ForgeStatus, DaemonCallError | ApiError>
    readonly forgeDisconnect: Effect.Effect<void, DaemonCallError | ApiError>
  }
>()("@agent-os/daemon/api/DaemonClient") {}
