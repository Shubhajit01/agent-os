import { Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { row, singleton } from "../../sql/index.ts"
import {
  SecretKey,
  SecretStore,
  type SecretStoreError,
  SecretStoreUnavailable,
} from "../SecretStore.ts"
import { SecretStoreFile } from "./SecretStoreFile.ts"
import { type KeychainApi, makeSecretStoreKeychain, osKeychainApi } from "./SecretStoreKeychain.ts"

/** How the user agreed to keep secrets in files. Stored for audit. */
export const FileSecretsConsent = Schema.Struct({
  via: Schema.Literals(["prompt", "flag"]),
  at: Schema.DateTimeUtcFromString,
})
export type FileSecretsConsent = typeof FileSecretsConsent.Type

/**
 * The `file_secrets_consent` table: one row, written only when the user agrees to the file
 * fallback.
 */
export const FileSecretsConsentRow = row({ ...singleton, ...FileSecretsConsent.fields })

/** What the device has: does the OS secret manager answer, and did the user agree to files. */
export interface SecretBackendState {
  readonly keychain: boolean
  readonly fileConsent: Option.Option<FileSecretsConsent>
}

/** A probe key. Reading it (found or not) proves the OS secret manager answers. */
const PROBE = SecretKey.make("probe/available")

/**
 * The backend choice, for a given OS secret manager API (tests pass a fake).
 *
 * - `state`: asks the OS secret manager once, and reads the `file_secrets_consent` row of the
 *   state database.
 * - `allowFiles(consent)`: writes that row. Only `agent-os setup` calls it, after the user agreed.
 * - `layer`: the `SecretStore` the daemon uses:
 *   1. the OS secret manager when it answers;
 *   2. else the file store, only if the user agreed;
 *   3. else `SecretStoreUnavailable`. It never falls back on its own.
 */
export const makeSecretBackendChoice = (api: KeychainApi) => {
  const keychainLayer = makeSecretStoreKeychain(api)

  const keychainAnswers = Effect.flatMap(SecretStore, (store) => store.get(PROBE)).pipe(
    Effect.provide(keychainLayer),
    Effect.as(true),
    Effect.catch((_: SecretStoreError) => Effect.succeed(false)),
  )

  const readConsent = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const found = yield* SqlSchema.findOneOption({
      Request: Schema.Void,
      Result: FileSecretsConsentRow,
      execute: () => sql`SELECT * FROM file_secrets_consent`,
    })(undefined).pipe(
      // A broken row counts as no consent: the user is asked again.
      Effect.orElseSucceed(() => Option.none()),
    )
    return Option.map(found, ({ via, at }): FileSecretsConsent => ({ via, at }))
  })

  const state = Effect.gen(function* () {
    const keychain = yield* keychainAnswers
    const fileConsent = yield* readConsent
    return { keychain, fileConsent } satisfies SecretBackendState
  })

  const allowFiles = (consent: FileSecretsConsent) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* SqlSchema.void({
        Request: FileSecretsConsentRow,
        execute: (r) => sql`INSERT OR REPLACE INTO file_secrets_consent ${sql.insert(r)}`,
      })({ singleton: 1, ...consent })
    })

  const layer = Layer.unwrap(
    Effect.gen(function* () {
      const now = yield* state
      if (now.keychain) return keychainLayer
      if (Option.isSome(now.fileConsent)) return SecretStoreFile
      return yield* new SecretStoreUnavailable({
        reason:
          "no OS secret manager answers (on Linux, install libsecret), and file secrets are not allowed. Run: agent-os setup --file-secrets",
      })
    }),
  )

  return { state, allowFiles, layer }
}

/** The backend choice on this device's OS secret manager. */
export const SecretBackendChoice = makeSecretBackendChoice(osKeychainApi)

/** The `SecretStore` the daemon uses (see `makeSecretBackendChoice`). */
export const SecretStoreLive = SecretBackendChoice.layer
