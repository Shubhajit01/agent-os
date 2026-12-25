import { DaemonServedRpcs } from "@agent-os/protocol"
import { BunSocketServer } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { Home } from "../../device/index.ts"
import { DaemonHandlersForEveryTransport } from "./DaemonHandlersForEveryTransport.ts"

/**
 * The socket listens at `<home>/daemon.sock`. `PlatformLive` has already checked the device guard
 * and taken the single-instance lock, which removes a stale socket. A failure stops start-up.
 */
const SocketLive = Layer.unwrap(
  Effect.map(Home, (home) => BunSocketServer.layer({ path: home.socketPath })),
)

/**
 * The daemon's local API over the Unix socket `<home>/daemon.sock`: Effect RPC, NDJSON frames.
 * Only the transport lives here; the handlers are shared with `DaemonServerWebSocket`.
 */
export const DaemonServerUnixSocket = RpcServer.layer(DaemonServedRpcs).pipe(
  Layer.provide(DaemonHandlersForEveryTransport),
  Layer.provide(RpcServer.layerProtocolSocketServer),
  Layer.provide(RpcSerialization.layerNdjson),
  Layer.provide(SocketLive),
)
