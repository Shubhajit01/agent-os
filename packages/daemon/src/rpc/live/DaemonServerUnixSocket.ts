import { DaemonServedRpcs } from "@agent-os/protocol"
import { BunSocketServer } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { AgentHandlersLive } from "../../agent/index.ts"
import { Home } from "../../device/index.ts"
import { SchedulerHandlersLive, TaskAttemptHandlersLive } from "../../execution/index.ts"
import { ForgeHandlersLive } from "../../forge/index.ts"
import { DaemonHandlersLive, Lifecycle } from "../../lifecycle/index.ts"
import { PlanningHandlersLive } from "../../planning/index.ts"
import { ProjectHandlersLive } from "../../project/index.ts"
import {
  RequirementHandlersLive,
  RequirementRefinementHandlersLive,
} from "../../requirement/index.ts"
import { SettingsHandlersLive } from "../../settings/index.ts"

/**
 * Start order: the single-instance lock is taken (it removes a stale socket), then the socket
 * listens. `PlatformLive` has already checked the device guard. A failure stops start-up.
 */
const SocketLive = Layer.unwrap(
  Effect.gen(function* () {
    const lifecycle = yield* Lifecycle
    const home = yield* Home
    yield* lifecycle.acquire
    return BunSocketServer.layer({ path: home.socketPath })
  }),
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
