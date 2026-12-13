import type { ForgeConnection } from "@agent-os/domain"
import { Context, type Effect, type Option, type Redacted } from "effect"
import type { ForgeConfigError } from "./Errors.ts"

/** The saved connection with its token. */
export interface SavedForge {
  readonly connection: ForgeConnection
  readonly token: Redacted.Redacted<string>
}

/**
 * The device's forge connection. Phase 1 has one forge per device.
 *
 * Storage (Layer after approval: `ForgeConfigLive`):
 * - `~/.agent-os/forge.json` (mode 0600): the `ForgeConnection`, no secret.
 * - the token: `SecretStore` key `forge/<provider>`.
 * `save` writes the token first and `forge.json` last, so `forge.json` never names a token
 * that is not there. `remove` does the reverse.
 */
export class ForgeConfig extends Context.Service<
  ForgeConfig,
  {
    /** `None` when no forge is connected. Fails when `forge.json` names a missing token. */
    readonly get: Effect.Effect<Option.Option<SavedForge>, ForgeConfigError>
    readonly save: (forge: SavedForge) => Effect.Effect<void, ForgeConfigError>
    /** No-op when nothing is saved. */
    readonly remove: Effect.Effect<void, ForgeConfigError>
  }
>()("@agent-os/daemon/forge/ForgeConfig") {}
