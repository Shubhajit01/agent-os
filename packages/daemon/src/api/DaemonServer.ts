import { DaemonCoreRpcs } from "@agent-os/protocol"
import { BunSocketServer } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { Home } from "../platform/Home.ts"
import { Lifecycle } from "../platform/Lifecycle.ts"
import { DaemonHandlersLive } from "./DaemonHandlers.ts"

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

/** The daemon's local API: Effect RPC, NDJSON frames, over `<home>/daemon.sock`. */
export const DaemonServerLive = RpcServer.layer(DaemonCoreRpcs).pipe(
  Layer.provide(DaemonHandlersLive),
  Layer.provide(RpcServer.layerProtocolSocketServer),
  Layer.provide(RpcSerialization.layerNdjson),
  Layer.provide(SocketLive),
)
