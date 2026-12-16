import { ForgeRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { ForgeConnector } from "./ForgeConnector.ts"

/** Forge errors name their fields by value only, such as the forge URL. */
const toForgeApiError = (e: TaggedFailure) => toApiError(e, "values")

/**
 * Handlers for `forge.setup`, `forge.status` and `forge.disconnect`. Transport-free: every
 * server Layer (Unix socket now; WebSocket and WebRTC later) shares them.
 */
export const ForgeHandlersLive = ForgeRpcs.toLayer(
  Effect.gen(function* () {
    const connector = yield* ForgeConnector
    return {
      "forge.setup": ({ provider, target }) =>
        connector.connect({ provider, target }).pipe(Effect.mapError(toForgeApiError)),
      "forge.status": () => connector.status.pipe(Effect.mapError(toForgeApiError)),
      "forge.disconnect": () => connector.disconnect.pipe(Effect.mapError(toForgeApiError)),
    }
  }),
)
