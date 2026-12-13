import { ForgeConnection, ForgeProvider } from "@agent-os/domain"
import { Effect, FileSystem, Layer, Option, Path, Random, Schema } from "effect"
import { DeviceGuard } from "../platform/DeviceGuard.ts"
import { Home } from "../platform/Home.ts"
import { SecretKey, SecretStore } from "../platform/SecretStore.ts"
import { ForgeConnectionStoreError } from "./Errors.ts"
import { ForgeConnectionStore } from "./ForgeConnectionStore.ts"

/** `~/.agent-os/forge.json`, version 1. It never holds a secret. */
export const FORGE_FILE = "forge.json"

const ForgeFile = Schema.Struct({ v: Schema.Literal(1), connection: ForgeConnection })
const ForgeJson = Schema.fromJsonString(ForgeFile, { space: 2 })
const decode = Schema.decodeUnknownEffect(ForgeJson)
const encode = Schema.encodeEffect(ForgeJson)

/** The SecretStore key of a provider's token: `forge/gitea`. */
export const tokenKey = (provider: ForgeProvider) => SecretKey.make(`forge/${provider}`)

const fail = (e: unknown) =>
  new ForgeConnectionStoreError({
    reason:
      typeof e === "object" && e !== null && "reason" in e && typeof e.reason === "string"
        ? e.reason
        : e instanceof Error
          ? e.message
          : String(e),
  })

/**
 * `ForgeConnectionStore` on `forge.json` and the `SecretStore`.
 * - `save`: the token first, then `forge.json` (temp file 0600, then rename). So `forge.json`
 *   never names a token that is not there.
 * - `remove`: `forge.json` first, then the tokens of every provider. A crash in between leaves
 *   only a token with no `forge.json`; the next `save` or `remove` replaces or removes it.
 * - Every file write passes `DeviceGuard.allowWrite` first.
 */
export const ForgeConnectionStoreLive = Layer.effect(
  ForgeConnectionStore,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const guard = yield* DeviceGuard
    const secrets = yield* SecretStore
    const file = (yield* Path.Path).join((yield* Home).root, FORGE_FILE)

    const read = fs.readFileString(file).pipe(
      Effect.map(Option.some),
      Effect.catchTag("PlatformError", (e) =>
        e.reason._tag === "NotFound" ? Effect.succeed(Option.none()) : Effect.fail(e),
      ),
    )

    const write = (text: string) =>
      Effect.gen(function* () {
        const temp = `${file}.tmp-${(yield* Random.nextInt).toString(36)}`
        yield* guard.allowWrite(file)
        // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
        yield* fs.writeFileString(temp, `${text}\n`, { flag: "wx", mode: 0o600 })
        // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
        const renamed = fs.rename(temp, file)
        // biome-ignore lint/plugin/fs-write-via-guard: removes our own temp file after a failed rename
        yield* renamed.pipe(Effect.tapError(() => Effect.ignore(fs.remove(temp))))
      })

    return ForgeConnectionStore.of({
      get: Effect.gen(function* () {
        const text = yield* read
        if (Option.isNone(text)) return Option.none()
        const { connection } = yield* decode(text.value)
        const token = yield* secrets.get(tokenKey(connection.provider))
        if (Option.isNone(token)) {
          return yield* new ForgeConnectionStoreError({
            reason: `${FORGE_FILE} names a ${connection.provider} forge, but its token is missing. Run: agent-os forge setup`,
          })
        }
        return Option.some({ connection, token: token.value })
      }).pipe(Effect.mapError((e) => (e instanceof ForgeConnectionStoreError ? e : fail(e)))),

      save: ({ connection, token }) =>
        Effect.gen(function* () {
          const text = yield* encode({ v: 1, connection })
          yield* secrets.set(tokenKey(connection.provider), token)
          yield* write(text)
        }).pipe(Effect.mapError(fail)),

      remove: Effect.gen(function* () {
        yield* guard.allowWrite(file)
        // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the target above
        const removed = fs.remove(file)
        yield* removed.pipe(
          Effect.catchTag("PlatformError", (e) =>
            e.reason._tag === "NotFound" ? Effect.void : Effect.fail(e),
          ),
        )
        // biome-ignore lint/plugin/fs-write-via-guard: SecretStore.remove, not a FileSystem call
        const forget = (p: ForgeProvider) => secrets.remove(tokenKey(p))
        yield* Effect.forEach(ForgeProvider.literals, forget, { discard: true })
      }).pipe(Effect.mapError(fail)),
    })
  }),
)
