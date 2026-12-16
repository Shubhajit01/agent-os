import type { ForgeConnection } from "@agent-os/domain"
import { Context, Effect, Option, type Redacted } from "effect"
import { type ForgeConnectionStoreError, ForgeNotConnected } from "./Errors.ts"

/** The saved connection with its token. */
export interface SavedConnection {
  readonly connection: ForgeConnection
  readonly token: Redacted.Redacted<string>
}

/**
 * The device's forge connection. Phase 1 has one forge per device.
 *
 * Storage (Layer: `ForgeConnectionStoreSqlite`):
 * - the `forge` table of `~/.agent-os/agent-os.sqlite`: the `ForgeConnection`, no secret.
 * - the token: `SecretStore` key `forge/<provider>`.
 * `save` writes the token first and the row last, so the row never names a token that is
 * not there. `remove` does the reverse.
 */
export class ForgeConnectionStore extends Context.Service<
  ForgeConnectionStore,
  {
    /** `None` when no forge is connected. Fails when the saved forge has no token. */
    readonly get: Effect.Effect<Option.Option<SavedConnection>, ForgeConnectionStoreError>
    readonly save: (forge: SavedConnection) => Effect.Effect<void, ForgeConnectionStoreError>
    /** No-op when nothing is saved. */
    readonly remove: Effect.Effect<void, ForgeConnectionStoreError>
  }
>()("@agent-os/daemon/forge/ForgeConnectionStore") {}

/** The saved connection, or `ForgeNotConnected` when none is saved. */
export const savedConnection = (
  store: ForgeConnectionStore["Service"],
): Effect.Effect<SavedConnection, ForgeNotConnected | ForgeConnectionStoreError> =>
  Effect.flatMap(store.get, (saved) =>
    Option.match(saved, {
      onNone: () => Effect.fail(new ForgeNotConnected()),
      onSome: Effect.succeed,
    }),
  )
