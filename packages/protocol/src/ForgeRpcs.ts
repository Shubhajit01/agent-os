import { ForgeStatus, ForgeUrl } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Step 3: forge (slice 2)
/** Where the forge is. The token crosses the local socket as text and is `Redacted` on both ends. */
export const ForgeTarget = Schema.Union([
  Schema.TaggedStruct("Managed", {}),
  Schema.TaggedStruct("External", {
    url: ForgeUrl,
    token: Schema.RedactedFromValue(Schema.NonEmptyString),
  }),
])
export type ForgeTarget = typeof ForgeTarget.Type

/**
 * The forge API. Errors are `ApiError` with `code` = the daemon error tag
 * (`ForgeAlreadyConnected`, `ForgeNotConnected`, `DockerUnavailable`, `LocalForgeContainerError`,
 * `ForgeUnreachable`, `ForgeAuthFailed`, `ForgeConnectionStoreError`); the CLI explains each code.
 */
export class ForgeRpcs extends RpcGroup.make(
  Rpc.make("forge.setup", {
    payload: { provider: Schema.Literal("gitea"), target: ForgeTarget },
    success: ForgeStatus,
    error: ApiError,
  }),
  Rpc.make("forge.status", { success: ForgeStatus, error: ApiError }),
  /** In managed mode it also stops the Gitea container; the data is kept. */
  Rpc.make("forge.disconnect", { error: ApiError }),
) {}
