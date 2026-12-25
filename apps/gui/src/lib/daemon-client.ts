import type { DaemonGuiServedRpcs } from "@agent-os/protocol"
import { Effect } from "effect"
import type { RpcClient, RpcClientError } from "effect/rpc"
import { createContext, useContext } from "solid-js"

/** The RPC client of the daemon, over the WebSocket. */
export type DaemonClient = RpcClient.FromGroup<
  typeof DaemonGuiServedRpcs,
  RpcClientError.RpcClientError
>

/** The connected daemon, for every screen under `ConnectionGate`. */
export const DaemonClientContext = createContext<DaemonClient>()

/** The connected daemon. Only under `ConnectionGate`, which provides it. */
export const useDaemonClient = (): DaemonClient => useContext(DaemonClientContext)

/**
 * Runs one daemon call as a promise, for an async `createMemo`. A failed call rejects the
 * promise, which the nearest `Errored` boundary shows.
 */
export const askDaemon = <A, E>(call: Effect.Effect<A, E>): Promise<A> => Effect.runPromise(call)
