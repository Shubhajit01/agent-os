import { Effect, FileSystem, Layer, Option, Path, Random, Redacted } from "effect"
import { DeviceGuard } from "./DeviceGuard.ts"
import { Home } from "./Home.ts"
import { type SecretKey, SecretStore, SecretStoreError } from "./SecretStore.ts"

/** The folder of the file fallback, under the home folder. */
export const SECRETS_DIR = "secrets"

/**
 * The file fallback of `SecretStore`: one file per key under `~/.agent-os/secrets/`.
 * Use it only where no OS secret manager answers, and only after the user agreed at setup
 * (the backend choice is a later PR; this Layer does not check consent).
 *
 * - Folders are mode 0700 and files 0600, so only this OS user can read them.
 * - `set` writes a temp file (0600) next to the target, then renames it: a reader sees the
 *   old value or the new one, never half a file.
 * - Every write first passes `DeviceGuard.allowWrite`.
 * - Errors hold the key and the reason, never the value.
 * The key pattern (`SecretKey`) has no `..` and no leading `/`, so a key always maps
 * to a file inside the secrets folder.
 */
export const SecretStoreFile = Layer.effect(
  SecretStore,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const guard = yield* DeviceGuard
    const dir = path.join((yield* Home).root, SECRETS_DIR)
    const fileOf = (key: SecretKey) => path.join(dir, ...key.split("/"))
    const fail = (key: SecretKey) => (e: unknown) =>
      e instanceof SecretStoreError
        ? e
        : new SecretStoreError({ key, reason: e instanceof Error ? e.message : String(e) })

    return SecretStore.of({
      backend: "file",
      set: (key, value) =>
        Effect.gen(function* () {
          const text = Redacted.value(value)
          if (text === "") return yield* new SecretStoreError({ key, reason: "the value is empty" })
          const file = fileOf(key)
          const temp = `${file}.tmp-${(yield* Random.nextInt).toString(36)}`
          yield* guard.allowWrite(file)
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          yield* fs.makeDirectory(path.dirname(file), { recursive: true, mode: 0o700 })
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          yield* fs.chmod(dir, 0o700)
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          yield* fs.writeFileString(temp, text, { flag: "wx", mode: 0o600 })
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          yield* fs.rename(temp, file).pipe(
            // biome-ignore lint/plugin/fs-write-via-guard: removes our own temp file after a failed rename
            Effect.tapError(() => Effect.ignore(fs.remove(temp))),
          )
        }).pipe(Effect.mapError(fail(key))),
      get: (key) =>
        fs.readFileString(fileOf(key)).pipe(
          Effect.map((text) => Option.some(Redacted.make(text))),
          Effect.catchTag("PlatformError", (e) =>
            e.reason._tag === "NotFound" ? Effect.succeed(Option.none()) : Effect.fail(e),
          ),
          Effect.mapError(fail(key)),
        ),
      remove: (key) =>
        Effect.gen(function* () {
          const file = fileOf(key)
          yield* guard.allowWrite(file)
          // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
          const removed = fs.remove(file)
          yield* removed.pipe(
            Effect.catchTag("PlatformError", (e) =>
              e.reason._tag === "NotFound" ? Effect.void : Effect.fail(e),
            ),
          )
        }).pipe(Effect.mapError(fail(key))),
    })
  }),
)
