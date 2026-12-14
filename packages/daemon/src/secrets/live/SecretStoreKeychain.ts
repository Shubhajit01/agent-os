import { Effect, Layer, Option, Redacted } from "effect"
import { Home } from "../../device/index.ts"
import { type SecretKey, SecretStore, SecretStoreError } from "../SecretStore.ts"

/** The part of the OS secret manager API that we use. `Bun.secrets` has this shape. */
export interface KeychainApi {
  readonly get: (entry: { service: string; name: string }) => Promise<string | null>
  readonly set: (entry: { service: string; name: string; value: string }) => Promise<void>
  readonly delete: (entry: { service: string; name: string }) => Promise<boolean>
}

/**
 * The service name of our entries in the OS secret manager: `agent-os:<home root>`.
 * The home root is in the name, so two homes on one device (such as a test home) never
 * see each other's secrets.
 */
export const keychainService = (root: string) => `agent-os:${root}`

/**
 * A `SecretStore` on the OS secret manager, through `api`.
 * Error messages hold the key and the OS reason, never the value.
 */
export const makeSecretStoreKeychain = (api: KeychainApi) =>
  Layer.effect(
    SecretStore,
    Effect.gen(function* () {
      const service = keychainService((yield* Home).root)
      const call = <A>(key: SecretKey, op: () => Promise<A>) =>
        Effect.tryPromise({
          try: op,
          catch: (e) =>
            new SecretStoreError({ key, reason: e instanceof Error ? e.message : String(e) }),
        })
      return SecretStore.of({
        backend: "keychain",
        set: (key, value) => {
          const text = Redacted.value(value)
          // The OS API deletes the entry when the value is empty. That must never happen by mistake.
          if (text === "") {
            return Effect.fail(new SecretStoreError({ key, reason: "the value is empty" }))
          }
          return call(key, () => api.set({ service, name: key, value: text }))
        },
        get: (key) =>
          call(key, () => api.get({ service, name: key })).pipe(
            Effect.map((text) =>
              text === null ? Option.none() : Option.some(Redacted.make(text)),
            ),
          ),
        remove: (key) => call(key, () => api.delete({ service, name: key })).pipe(Effect.asVoid),
      })
    }),
  )

/**
 * The OS secret manager: macOS Keychain, libsecret on Linux, Windows Credential Manager.
 * Needs Home. Where no secret manager answers (such as Linux without libsecret), every call
 * fails with `SecretStoreError`; the backend choice (a later PR) then asks for the file fallback.
 */
/** The OS secret manager API of this process. */
export const osKeychainApi: KeychainApi =
  // biome-ignore lint/style/noRestrictedGlobals: Effect has no OS secret manager service; Bun.secrets is the platform API
  Bun.secrets

export const SecretStoreKeychain = makeSecretStoreKeychain(osKeychainApi)
