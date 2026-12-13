import { Effect, FileSystem, Layer, Option, Path, Random, Schema } from "effect"
import { DeviceGuard } from "./DeviceGuard.ts"
import { Home } from "./Home.ts"
import {
  SecretKey,
  SecretStore,
  type SecretStoreError,
  SecretStoreUnavailable,
} from "./SecretStore.ts"
import { SecretStoreFile } from "./SecretStoreFile.ts"
import { type KeychainApi, makeSecretStoreKeychain, osKeychainApi } from "./SecretStoreKeychain.ts"

/** `~/.agent-os/secret-backend.json`: written only when the user agrees to the file fallback. */
export const SECRET_BACKEND_FILE = "secret-backend.json"

/** How the user agreed to keep secrets in files. Stored for audit. */
export const FileSecretsConsent = Schema.Struct({
  via: Schema.Literals(["prompt", "flag"]),
  at: Schema.DateTimeUtcFromString,
})
export type FileSecretsConsent = typeof FileSecretsConsent.Type

const BackendFile = Schema.Struct({
  v: Schema.Literal(1),
  backend: Schema.Literal("file"),
  consent: FileSecretsConsent,
})
const BackendJson = Schema.fromJsonString(BackendFile, { space: 2 })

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
 * - `state`: asks the OS secret manager once, and reads `secret-backend.json`.
 * - `allowFiles(consent)`: writes `secret-backend.json` (0600, temp file + rename, DeviceGuard
 *   checked). Only `agent-os setup` calls it, after the user agreed.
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

  const consentPath = Effect.gen(function* () {
    return (yield* Path.Path).join((yield* Home).root, SECRET_BACKEND_FILE)
  })

  const readConsent = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const file = yield* consentPath
    const text = yield* fs.readFileString(file).pipe(Effect.option)
    if (Option.isNone(text)) return Option.none<FileSecretsConsent>()
    // A broken file counts as no consent: the user is asked again.
    return yield* Schema.decodeUnknownEffect(BackendJson)(text.value).pipe(
      Effect.map((f) => Option.some(f.consent)),
      Effect.orElseSucceed(() => Option.none<FileSecretsConsent>()),
    )
  })

  const state = Effect.gen(function* () {
    const keychain = yield* keychainAnswers
    const fileConsent = yield* readConsent
    return { keychain, fileConsent } satisfies SecretBackendState
  })

  const allowFiles = (consent: FileSecretsConsent) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const guard = yield* DeviceGuard
      const file = yield* consentPath
      const text = yield* Schema.encodeEffect(BackendJson)({ v: 1, backend: "file", consent })
      const temp = `${file}.tmp-${(yield* Random.nextInt).toString(36)}`
      yield* guard.allowWrite(file)
      // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
      yield* fs.writeFileString(temp, `${text}\n`, { flag: "wx", mode: 0o600 })
      // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
      const renamed = fs.rename(temp, file)
      // biome-ignore lint/plugin/fs-write-via-guard: removes our own temp file after a failed rename
      yield* renamed.pipe(Effect.tapError(() => Effect.ignore(fs.remove(temp))))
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
