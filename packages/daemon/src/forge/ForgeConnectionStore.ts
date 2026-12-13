import type { ForgeConnection } from "@agent-os/domain"
import { Context, type Effect, type Option, type Redacted } from "effect"
import type { ForgeConnectionStoreError } from "./Errors.ts"

/** The saved connection with its token. */
export interface SavedConnection {
  readonly connection: ForgeConnection
  readonly token: Redacted.Redacted<string>
}

/**
 * The device's forge connection. Phase 1 has one forge per device.
 *
 * Storage (Layer after approval: `ForgeConnectionStoreLive`):
 * - `~/.agent-os/forge.json` (mode 0600): the `ForgeConnection`, no secret.
 * - the token: `SecretStore` key `forge/<provider>`.
 * `save` writes the token first and `forge.json` last, so `forge.json` never names a token
 * that is not there. `remove` does the reverse.
 */
export class ForgeConnectionStore extends Context.Service<
  ForgeConnectionStore,
  {
    /** `None` when no forge is connected. Fails when `forge.json` names a missing token. */
    readonly get: Effect.Effect<Option.Option<SavedConnection>, ForgeConnectionStoreError>
    readonly save: (forge: SavedConnection) => Effect.Effect<void, ForgeConnectionStoreError>
    /** No-op when nothing is saved. */
    readonly remove: Effect.Effect<void, ForgeConnectionStoreError>
  }
>()("@agent-os/daemon/forge/ForgeConnectionStore") {}
