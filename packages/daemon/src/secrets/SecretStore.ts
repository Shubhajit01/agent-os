import { Context, type Effect, type Option, type Redacted, Schema } from "effect"

/**
 * The name of a secret, such as `forge/gitea`. Lower case letters, digits, `.`, `_`, `-`,
 * and `/` between parts. No `..` and no leading `/`, so a key can never point out of the store.
 */
export const SecretKey = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*(\/[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*)*$/),
).pipe(Schema.brand("SecretKey"))
export type SecretKey = typeof SecretKey.Type

/**
 * Where secrets are kept.
 * - `keychain`: the OS secret manager (macOS Keychain, libsecret on Linux, Windows Credential
 *   Manager). The default.
 * - `file`: one 0600 file per key under `~/.agent-os/secrets/`. Only a fallback for a device
 *   with no OS secret manager (such as a Linux server without libsecret), and only after the
 *   user agrees at `agent-os setup`.
 */
export const SecretBackend = Schema.Literals(["keychain", "file"])
export type SecretBackend = typeof SecretBackend.Type

/** A read or write of one secret failed. */
export class SecretStoreError extends Schema.TaggedError<SecretStoreError>()("SecretStoreError", {
  key: Schema.String,
  reason: Schema.String,
}) {}

/**
 * The OS secret manager does not answer, and the user did not agree to the file fallback.
 * The CLI tells the user to install libsecret, or to run `agent-os setup --file-secrets`.
 */
export class SecretStoreUnavailable extends Schema.TaggedError<SecretStoreUnavailable>()(
  "SecretStoreUnavailable",
  { reason: Schema.String },
) {}

/**
 * Keeps secrets (forge tokens now; more later) on this device only.
 *
 * Rules for every secret and credential:
 * - The value is `Redacted` in every type, so a log or an error that prints it shows `<redacted>`.
 * - It never goes into the Core state, logs, config files (`forge.json`), the forge, or a plain CLI flag.
 * - It is read only when a call needs it, and is not kept in other services.
 *
 * Layers (after approval):
 * - `SecretStoreKeychain`: `Bun.secrets`, service name `agent-os`, account = the key.
 *   Uses `Bun` with one lint exception: Effect has no OS secret manager service.
 * - `SecretStoreFile`: the fallback above (folder 0700, file 0600, atomic write by rename,
 *   writes checked by DeviceGuard).
 * The daemon picks the backend at start: `keychain` when it answers; else `file` only if the
 * user agreed at setup (recorded in `~/.agent-os/secret-backend.json`); else
 * `SecretStoreUnavailable`. It never falls back on its own.
 */
export class SecretStore extends Context.Service<
  SecretStore,
  {
    readonly backend: SecretBackend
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
