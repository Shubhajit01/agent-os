import { ApiError, DaemonServedRpcs } from "@agent-os/protocol"
import { BunServices, BunSocket } from "@effect/platform-bun"
import { Cause, type Duration, Effect, Layer, Option } from "effect"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import { Home } from "../platform/Home.ts"
import { socketAnswers } from "../platform/LifecycleLive.ts"
import { DaemonClient, DaemonNotRunning, DaemonUnreachable } from "./DaemonClient.ts"

type Client = RpcClient.FromGroup<typeof DaemonServedRpcs, RpcClientError.RpcClientError>

export interface DaemonClientUnixSocketOptions {
  /** Limit for one call. Default 5 seconds. */
  readonly callTimeout?: Duration.Input
  /** Limit for the daemon to stop after `daemon.shutdown`. Default 5 seconds. */
  readonly stopTimeout?: Duration.Input
  /** Limit for `forge.setup`, which can pull the Gitea image. Default 10 minutes. */
  readonly setupTimeout?: Duration.Input
}

/**
 * Effect RPC client (the `effect/rpc` library) over `<home>/daemon.sock`, NDJSON frames.
 * Each call opens a connection and closes it. Commands are short, so a pool gives nothing.
 * - A socket that does not answer gives `DaemonNotRunning`, before any RPC.
 * - `ApiError` from the daemon passes through as it is: the call worked, the use case failed.
 * - Any other RPC failure or a call over its time limit gives `DaemonUnreachable`.
 */
export const makeDaemonClientUnixSocket = (options: DaemonClientUnixSocketOptions = {}) =>
  Layer.effect(
    DaemonClient,
    Effect.gen(function* () {
      const home = yield* Home
      const socketPath = home.socketPath
      const callTimeout = options.callTimeout ?? "5 seconds"
      const stopTimeout = options.stopTimeout ?? "5 seconds"
      const setupTimeout = options.setupTimeout ?? "10 minutes"

      const unreachable = (message: string) => new DaemonUnreachable({ socketPath, message })

      const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocket.layerNet({ path: socketPath })),
        Layer.provide(BunServices.layer),
      )

      /** One call. Forge calls can fail with `ApiError`; it passes through to the caller. */
      const callApi = <A, E = never>(
        use: (client: Client) => Effect.Effect<A, RpcClientError.RpcClientError | E>,
        timeout: Duration.Input = callTimeout,
      ): Effect.Effect<A, DaemonNotRunning | DaemonUnreachable | ApiError> =>
        Effect.gen(function* () {
          if (!(yield* socketAnswers(socketPath)))
            return yield* new DaemonNotRunning({ socketPath })
          return yield* Effect.gen(function* () {
            const client = yield* RpcClient.make(DaemonServedRpcs)
            // The limit is on the call itself; the scope then closes the connection.
            return yield* use(client).pipe(
              Effect.timeoutOrElse({
                duration: timeout,
                orElse: () => Effect.fail(unreachable("no reply in time")),
              }),
            )
          }).pipe(
            Effect.scoped,
            Effect.provide(protocol),
            // `ApiError` is the daemon's answer: pass it on. Any other RPC error, a defect or an
            // interrupt (the server closed the connection) all mean the same to the CLI: the
            // daemon is there, but the call did not work.
            Effect.catchCause((cause) =>
              Effect.fail(
                Option.match(Cause.findErrorOption(cause), {
                  onSome: (e): ApiError | DaemonUnreachable =>
                    e instanceof ApiError ? e : unreachable(errorMessage(e)),
                  onNone: () => unreachable("the connection closed before the reply"),
                }),
              ),
            ),
          )
        })

      /** A core call: its RPC has no `ApiError`, so one can only mean a wrong daemon. */
      const call = <A>(use: (client: Client) => Effect.Effect<A, RpcClientError.RpcClientError>) =>
        callApi(use).pipe(Effect.catchTag("ApiError", (e) => Effect.fail(unreachable(e.message))))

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
        forgeSetup: (input) => callApi((c) => c["forge.setup"](input), setupTimeout),
        forgeStatus: callApi((c) => c["forge.status"]()),
        forgeDisconnect: callApi((c) => c["forge.disconnect"]()),
      })
    }),
  )

const errorMessage = (e: unknown): string =>
  typeof e === "object" && e !== null && "message" in e && typeof e.message === "string"
    ? e.message
    : String(e)

export const DaemonClientUnixSocket = makeDaemonClientUnixSocket()
