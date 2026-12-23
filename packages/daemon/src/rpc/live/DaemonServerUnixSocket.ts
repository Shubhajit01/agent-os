import { DaemonServedRpcs } from "@agent-os/protocol"
import { BunSocketServer } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { AgentHandlersLive } from "../../agent/index.ts"
import { Home } from "../../device/index.ts"
import { SchedulerHandlersLive, TaskAttemptHandlersLive } from "../../execution/index.ts"
import { ForgeHandlersLive } from "../../forge/index.ts"
import { DaemonHandlersLive } from "../../lifecycle/index.ts"
import { PlanningHandlersLive } from "../../planning/index.ts"
import { ProjectHandlersLive } from "../../project/index.ts"
import {
  RequirementHandlersLive,
  RequirementRefinementHandlersLive,
} from "../../requirement/index.ts"
import { SettingsHandlersLive } from "../../settings/index.ts"

/**
 * The socket listens at `<home>/daemon.sock`. `PlatformLive` has already checked the device guard
 * and taken the single-instance lock, which removes a stale socket. A failure stops start-up.
 */
const SocketLive = Layer.unwrap(
  Effect.map(Home, (home) => BunSocketServer.layer({ path: home.socketPath })),
)

/**
 * The daemon's local API over the Unix socket `<home>/daemon.sock`: Effect RPC, NDJSON frames.
 * Only the transport lives here. The handlers (`DaemonHandlersLive`, `ForgeHandlersLive`,
 * `ProjectHandlersLive`, `AgentHandlersLive`, `RequirementHandlersLive`,
 * `RequirementRefinementHandlersLive`, `PlanningHandlersLive`, `SchedulerHandlersLive`,
 * `SettingsHandlersLive`, `TaskAttemptHandlersLive`) are
 * shared, so later server Layers
 * (`DaemonServerWebSocket` for the local GUI, `DaemonServerWebRtc` in Phase 2) reuse it.
 */
export const DaemonServerUnixSocket = RpcServer.layer(DaemonServedRpcs).pipe(
  Layer.provide([
    DaemonHandlersLive,
    ForgeHandlersLive,
    ProjectHandlersLive,
    AgentHandlersLive,
    RequirementHandlersLive,
    RequirementRefinementHandlersLive,
    PlanningHandlersLive,
    SchedulerHandlersLive,
    SettingsHandlersLive,
    TaskAttemptHandlersLive,
  ]),
  Layer.provide(RpcServer.layerProtocolSocketServer),
  Layer.provide(RpcSerialization.layerNdjson),
  Layer.provide(SocketLive),
)
