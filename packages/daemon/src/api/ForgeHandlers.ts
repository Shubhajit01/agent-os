import { ApiError, ForgeRpcs } from "@agent-os/protocol"
import { Effect } from "effect"
import { ForgeConnector } from "../forge/ForgeConnector.ts"

/** The daemon errors of the forge use case, each with a message for the user. */
type ForgeError = {
  readonly _tag: string
  readonly message: string
}

/**
 * At the RPC edge every forge error becomes `ApiError`: `code` is the error tag (the CLI picks
 * the next step by it), `message` is the error's own words. Messages never hold a token.
 */
const toApiError = (e: ForgeError) =>
  new ApiError({ code: e._tag, message: e.message || describe(e) })

/** Some errors have no message of their own; give their fields in words. */
const describe = (e: ForgeError): string => {
  const fields = Object.entries(e)
    .filter(([k, v]) => k !== "_tag" && typeof v === "string")
    .map(([k, v]) => `${k}: ${v}`)
  return fields.length > 0 ? fields.join(", ") : e._tag
}

/**
 * Handlers for `forge.setup`, `forge.status` and `forge.disconnect`. Transport-free: every
 * server Layer (Unix socket now; WebSocket and WebRTC later) shares them.
 */
export const ForgeHandlersLive = ForgeRpcs.toLayer(
  Effect.gen(function* () {
    const connector = yield* ForgeConnector
    return {
      "forge.setup": ({ provider, target }) =>
        connector.connect({ provider, target }).pipe(Effect.mapError(toApiError)),
      "forge.status": () => connector.status.pipe(Effect.mapError(toApiError)),
      "forge.disconnect": () => connector.disconnect.pipe(Effect.mapError(toApiError)),
    }
  }),
)
