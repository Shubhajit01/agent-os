import { ForgeConnection, ForgeProvider } from "@agent-os/domain"
import { Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { SecretKey, SecretStore } from "../../secrets/index.ts"
import { row, singleton } from "../../sql/index.ts"
import { ForgeConnectionStoreError } from "../Errors.ts"
import { ForgeConnectionStore } from "../ForgeConnectionStore.ts"

/** The `forge` table: one row, this device's forge. It never holds a secret. */
export const ForgeRow = row({ ...singleton, ...ForgeConnection.fields })

/** The SecretStore key of a provider's token: `forge/gitea`. */
export const tokenKey = (provider: ForgeProvider) => SecretKey.make(`forge/${provider}`)

const fail = (e: unknown) =>
  e instanceof ForgeConnectionStoreError
    ? e
    : new ForgeConnectionStoreError({
        reason:
          typeof e === "object" && e !== null && "reason" in e && typeof e.reason === "string"
            ? e.reason
            : e instanceof Error
              ? e.message
              : String(e),
      })

/**
 * `ForgeConnectionStore` on the `forge` table of the state database and the `SecretStore`.
 * - `save`: the token first, then the row. So the row never names a token that is not there.
 * - `remove`: the row first, then the tokens of every provider. A crash in between leaves only
 *   a token with no row; the next `save` or `remove` replaces or removes it.
 * Needs `SqlClient` (`StateDatabaseSqlite`) and `SecretStore`.
 */
export const ForgeConnectionStoreSqlite = Layer.effect(
  ForgeConnectionStore,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const secrets = yield* SecretStore
    const read = SqlSchema.findOneOption({
      Request: Schema.Void,
      Result: ForgeRow,
      execute: () => sql`SELECT * FROM forge`,
    })
    const write = SqlSchema.void({
      Request: ForgeRow,
      execute: (r) => sql`INSERT OR REPLACE INTO forge ${sql.insert(r)}`,
    })

    return ForgeConnectionStore.of({
      get: Effect.gen(function* () {
        const found = yield* read(undefined)
        if (Option.isNone(found)) return Option.none()
        const { singleton: _, ...connection } = found.value
        const token = yield* secrets.get(tokenKey(connection.provider))
        if (Option.isNone(token)) {
          return yield* new ForgeConnectionStoreError({
            reason: `a ${connection.provider} forge is saved, but its token is missing. Run: agent-os forge setup`,
          })
        }
        return Option.some({ connection, token: token.value })
      }).pipe(Effect.mapError(fail)),

      save: ({ connection, token }) =>
        Effect.gen(function* () {
          yield* secrets.set(tokenKey(connection.provider), token)
          yield* write({ singleton: 1, ...connection })
        }).pipe(Effect.mapError(fail)),

      remove: Effect.gen(function* () {
        yield* sql`DELETE FROM forge`
        // biome-ignore lint/plugin/fs-write-via-guard: SecretStore.remove, not a FileSystem call
        const forget = (p: ForgeProvider) => secrets.remove(tokenKey(p))
        yield* Effect.forEach(ForgeProvider.literals, forget, { discard: true })
      }).pipe(Effect.mapError(fail)),
    })
  }),
)
