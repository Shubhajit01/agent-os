import { Context, type Effect, type Option, type Redacted, Schema } from "effect"

/**
 * The name of a secret, such as `forge/gitea`. Lower case letters, digits, `.`, `_`, `-`,
 * and `/` between parts. No `..` and no leading `/`, so a key can never point out of the store.
 */
export const SecretKey = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*(\/[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*)*$/),
).pipe(Schema.brand("SecretKey"))
export type SecretKey = typeof SecretKey.Type

export class SecretStoreError extends Schema.TaggedError<SecretStoreError>()("SecretStoreError", {
  key: Schema.String,
  reason: Schema.String,
}) {}

/**
 * Keeps secrets (forge tokens now; more later) on this device only. Secrets never go into
 * events, logs, `forge.json` or the forge. Values are `Redacted`, so a log or an error that
 * prints one shows `<redacted>`.
 *
 * Phase 1 Layer (after approval): `SecretStoreLive`, one file per key under
 * `~/.agent-os/secrets/` (folder 0700, file 0600, writes checked by DeviceGuard).
 * An OS keychain Layer can come later without callers changing.
 */
export class SecretStore extends Context.Service<
  SecretStore,
  {
    /** Writes or replaces the secret. Atomic: a reader sees the old value or the new one. */
    readonly set: (
      key: SecretKey,
      value: Redacted.Redacted<string>,
    ) => Effect.Effect<void, SecretStoreError>
    readonly get: (
      key: SecretKey,
    ) => Effect.Effect<Option.Option<Redacted.Redacted<string>>, SecretStoreError>
    /** No-op when the key is not there. */
    readonly remove: (key: SecretKey) => Effect.Effect<void, SecretStoreError>
  }
>()("@agent-os/daemon/platform/SecretStore") {}
