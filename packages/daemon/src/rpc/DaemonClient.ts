import type { ForgeStatus, ProjectId } from "@agent-os/domain"
import type {
  ApiError,
  DaemonStatus,
  ForgeRepoNameTaken,
  ForgeTarget,
  ProjectSummary,
  ToolCheck,
} from "@agent-os/protocol"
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
    /**
     * `agent-os init` (slice 3). `path` is absolute. A taken forge repo name is
     * `ForgeRepoNameTaken` with a suggested free name; the CLI asks and calls again. Init can
     * make a repo and push, so its time limit is long.
     */
    readonly projectInit: (input: {
      readonly path: string
      readonly name?: string
      readonly forgeRepo?: string
    }) => Effect.Effect<typeof ProjectSummary.Type, DaemonCallError | ApiError | ForgeRepoNameTaken>
    readonly projectList: Effect.Effect<
      ReadonlyArray<typeof ProjectSummary.Type>,
      DaemonCallError | ApiError
    >
    readonly projectForget: (id: ProjectId) => Effect.Effect<void, DaemonCallError | ApiError>
  }
>()("@agent-os/daemon/api/DaemonClient") {}
