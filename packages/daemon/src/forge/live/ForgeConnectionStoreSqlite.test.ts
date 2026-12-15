import { describe, expect, test } from "bun:test"
import type { ForgeConnection } from "@agent-os/domain"
import { DateTime, Effect, Layer, Option, Redacted } from "effect"
import { SqlClient } from "effect/sql"
import { SecretStore, SecretStoreError } from "../../secrets/index.ts"
import { makeStateDatabaseForTests } from "../../state/index.ts"
import { ForgeConnectionStore } from "../ForgeConnectionStore.ts"
import { ForgeConnectionStoreSqlite, tokenKey } from "./ForgeConnectionStoreSqlite.ts"

/** A SecretStore in memory. `failSet` makes every set fail. */
const memorySecrets = (opts: { failSet?: boolean } = {}) => {
  const entries = new Map<string, string>()
  const layer = Layer.succeed(SecretStore, {
    backend: "keychain",
    set: (key, value) =>
      opts.failSet
        ? Effect.fail(new SecretStoreError({ key, reason: "keychain locked" }))
        : Effect.sync(() => void entries.set(key, Redacted.value(value))),
    get: (key) =>
      Effect.sync(() => Option.map(Option.fromNullishOr(entries.get(key)), Redacted.make)),
    remove: (key) => Effect.sync(() => void entries.delete(key)),
  })
  return { entries, layer }
}

const run = <A, E>(
  secrets: Layer.Layer<SecretStore>,
  body: Effect.Effect<A, E, ForgeConnectionStore | SqlClient.SqlClient>,
) =>
  Effect.runPromise(
    body.pipe(
      Effect.provide(
        ForgeConnectionStoreSqlite.pipe(
          Layer.provide(secrets),
          Layer.provideMerge(makeStateDatabaseForTests()),
        ),
      ),
    ),
  )

/** The raw rows of the `forge` table. */
const forgeRows = Effect.flatMap(SqlClient.SqlClient, (sql) => sql`SELECT * FROM forge`)

const connection: ForgeConnection = {
  provider: "gitea",
  mode: "managed",
  url: "http://127.0.0.1:3330",
  user: "agent-os",
  connectedAt: DateTime.makeUnsafe("2026-12-13T19:00:00.000Z"),
}

describe("ForgeConnectionStoreSqlite", () => {
  test("nothing saved: get is None, remove is a no-op", async () => {
    const { layer } = memorySecrets()
    const got = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.remove
        return yield* store.get
      }),
    )
    expect(Option.isNone(got)).toBe(true)
  })

  test("save then get returns the connection and the token", async () => {
    const { layer, entries } = memorySecrets()
    const got = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.save({ connection, token: Redacted.make("tok-123") })
        return yield* store.get
      }),
    )
    if (Option.isNone(got)) throw new Error("expected a saved connection")
    expect(got.value.connection).toEqual(connection)
    expect(Redacted.value(got.value.token)).toBe("tok-123")
    expect(entries.get(tokenKey("gitea"))).toBe("tok-123")
  })

  test("the row holds the connection, no token", async () => {
    const { layer } = memorySecrets()
    const rows = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.save({ connection, token: Redacted.make("tok-123") })
        yield* store.save({ connection, token: Redacted.make("tok-123") })
        return yield* forgeRows
      }),
    )
    expect(rows).toEqual([
      {
        singleton: 1,
        provider: "gitea",
        mode: "managed",
        url: connection.url,
        user: "agent-os",
        connected_at: "2026-12-13T19:00:00.000Z",
      },
    ])
  })

  test("the token goes first: if it cannot be saved, no row is written", async () => {
    const { layer } = memorySecrets({ failSet: true })
    const result = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        const error = yield* Effect.flip(
          store.save({ connection, token: Redacted.make("tok-123") }),
        )
        return { error, rows: yield* forgeRows }
      }),
    )
    expect(result.error._tag).toBe("ForgeConnectionStoreError")
    expect(result.error.reason).toBe("keychain locked")
    expect(result.rows).toEqual([])
  })

  test("a saved forge with a missing token is an error that says what to do", async () => {
    const { layer, entries } = memorySecrets()
    const error = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.save({ connection, token: Redacted.make("tok") })
        entries.clear()
        return yield* Effect.flip(store.get)
      }),
    )
    expect(error.reason).toContain("agent-os forge setup")
  })

  test("remove deletes the row and the token", async () => {
    const { layer, entries } = memorySecrets()
    const result = await run(
      layer,
      Effect.gen(function* () {
        const store = yield* ForgeConnectionStore
        yield* store.save({ connection, token: Redacted.make("tok") })
        yield* store.remove
        return { got: yield* store.get, rows: yield* forgeRows }
      }),
    )
    expect(Option.isNone(result.got)).toBe(true)
    expect(result.rows).toEqual([])
    expect(entries.size).toBe(0)
  })

  test("a broken row is an error, not a crash", async () => {
    const { layer } = memorySecrets()
    const error = await run(
      layer,
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`INSERT INTO forge VALUES (1, 'gitea', 'managed', 'x', 'agent-os', 'not a date')`
        return yield* Effect.flip(Effect.flatMap(ForgeConnectionStore, (s) => s.get))
      }),
    )
    expect(error._tag).toBe("ForgeConnectionStoreError")
  })
})
