import { DaemonCoreRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { Cause, type Duration, Effect, Layer, Option } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { Home } from "../platform/Home.ts"
import { socketAnswers } from "../platform/LifecycleLive.ts"
import { DaemonClient, DaemonNotRunning, DaemonUnreachable } from "./DaemonClient.ts"

type Client = RpcClient.FromGroup<typeof DaemonCoreRpcs, RpcClientError.RpcClientError>

export interface DaemonClientUnixSocketOptions {
  /** Limit for one call. Default 5 seconds. */
  readonly callTimeout?: Duration.Input
  /** Limit for the daemon to stop after `daemon.shutdown`. Default 5 seconds. */
  readonly stopTimeout?: Duration.Input
}

/**
 * Effect RPC client (the `effect/rpc` library) over `<home>/daemon.sock`, NDJSON frames.
 * Each call opens a connection and closes it. Commands are short, so a pool gives nothing.
 * - A socket that does not answer gives `DaemonNotRunning`, before any RPC.
 * - Any RPC failure or a call over `callTimeout` gives `DaemonUnreachable`.
 */
export const makeDaemonClientUnixSocket = (options: DaemonClientUnixSocketOptions = {}) =>
  Layer.effect(
    DaemonClient,
    Effect.gen(function* () {
      const home = yield* Home
      const socketPath = home.socketPath
      const callTimeout = options.callTimeout ?? "5 seconds"
      const stopTimeout = options.stopTimeout ?? "5 seconds"

      const unreachable = (message: string) => new DaemonUnreachable({ socketPath, message })

      const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocket.layerNet({ path: socketPath })),
        Layer.provide(BunServices.layer),
      )

      const call = <A>(use: (client: Client) => Effect.Effect<A, RpcClientError.RpcClientError>) =>
        Effect.gen(function* () {
          if (!(yield* socketAnswers(socketPath)))
            return yield* new DaemonNotRunning({ socketPath })
          return yield* Effect.gen(function* () {
            const client = yield* RpcClient.make(DaemonCoreRpcs)
            // The limit is on the call itself; the scope then closes the connection.
            return yield* use(client).pipe(
              Effect.timeoutOrElse({
                duration: callTimeout,
                orElse: () => Effect.fail(unreachable("no reply in time")),
              }),
            )
          }).pipe(
            Effect.scoped,
            Effect.provide(protocol),
            // An RPC error, a defect or an interrupt (the server closed the connection) all
            // mean the same to the CLI: the daemon is there, but the call did not work.
            Effect.catchCause((cause) =>
              Effect.fail(
                Option.match(Cause.findErrorOption(cause), {
                  onSome: (e) => unreachable(e.message),
                  onNone: () => unreachable("the connection closed before the reply"),
                }),
              ),
            ),
          )
        })

      const waitUntilStopped = Effect.gen(function* () {
        while (yield* socketAnswers(socketPath)) yield* Effect.sleep("25 millis")
      }).pipe(
        Effect.timeoutOrElse({
          duration: stopTimeout,
          orElse: () => Effect.fail(unreachable("the daemon did not stop in time")),
        }),
      )

      return DaemonClient.of({
        isRunning: socketAnswers(socketPath),
        status: call((c) => c["daemon.status"]()),
        doctor: call((c) => c["daemon.doctor"]()),
        shutdown: call((c) => c["daemon.shutdown"]()).pipe(Effect.andThen(waitUntilStopped)),
      })
    }),
  )

export const DaemonClientUnixSocket = makeDaemonClientUnixSocket()
