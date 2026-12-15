import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-bun"
import { Effect, Layer, Path } from "effect"
import { Reactivity } from "effect/reactivity"
import { SqlClient } from "effect/sql"
import { DeviceGuard, Home } from "../../device/index.ts"
import { StateError } from "../Errors.ts"
import { MIGRATIONS } from "./migrations.ts"

/** The one SQLite file of this device, for all projects: `~/.agent-os/agent-os.sqlite`. */
export const STATE_FILE = "agent-os.sqlite"

export const stateError = (e: unknown) =>
  e instanceof StateError
    ? e
    : new StateError({
        reason:
          typeof e === "object" && e !== null && "message" in e && typeof e.message === "string"
            ? e.message
            : String(e),
      })

/**
 * The `SqlClient` on `~/.agent-os/agent-os.sqlite`, opened once and shared by every Layer that
 * keeps state on this device (`StoreSqlite`, `DeviceIdentitySqlite`, `ProjectStoreSqlite`,
 * `ForgeConnectionStoreSqlite`, the secret backend choice). On open: `DeviceGuard.allowWrite`,
 * foreign keys on, WAL mode, then `SqliteMigrator` runs `migrations.ts`. Before it migrates a
 * file that has data, it copies it with `VACUUM INTO agent-os.sqlite.before-<version>`.
 * `migrations` is for tests. Needs `Home`, `DeviceGuard` and `Path`.
 */
export const makeStateDatabaseSqlite = (migrations: typeof MIGRATIONS = MIGRATIONS) =>
  Layer.effect(
    SqlClient.SqlClient,
    Effect.gen(function* () {
      const home = yield* Home
      const guard = yield* DeviceGuard
      const file = (yield* Path.Path).join(home.root, STATE_FILE)
      yield* guard.allowWrite(file)
      const sql = yield* SqliteClient.make({ filename: file }).pipe(
        Effect.provide(Reactivity.layer),
      )
      yield* sql`PRAGMA foreign_keys = ON`
      yield* sql`PRAGMA journal_mode = WAL`
      const latest = Math.max(0, ...Object.keys(migrations).map((k) => Number.parseInt(k, 10)))
      const done = yield* sql<{ n: number | null }>`
        SELECT max(migration_id) AS n FROM effect_sql_migrations`.pipe(
        Effect.map((rows) => rows[0]?.n ?? 0),
        Effect.orElseSucceed(() => 0),
      )
      if (done > 0 && done < latest) {
        const copy = `${file}.before-${latest}`
        yield* guard.allowWrite(copy)
        yield* sql`VACUUM INTO ${copy}`
      }
      yield* SqliteMigrator.run({ loader: SqliteMigrator.fromRecord(migrations) }).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
      )
      return sql
    }).pipe(Effect.mapError(stateError)),
  )

/** The state database with the shipped migrations. */
export const StateDatabaseSqlite = makeStateDatabaseSqlite()

/**
 * The state database at `filename` (default: in memory), with the shipped migrations, and no
 * guard: only for tests of the Layers that keep state in it.
 */
export const makeStateDatabaseForTests = (filename = ":memory:") =>
  Layer.effect(
    SqlClient.SqlClient,
    Effect.gen(function* () {
      const sql = yield* SqliteClient.make({ filename }).pipe(Effect.provide(Reactivity.layer))
      yield* sql`PRAGMA foreign_keys = ON`
      yield* SqliteMigrator.run({ loader: SqliteMigrator.fromRecord(MIGRATIONS) }).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
      )
      return sql
    }).pipe(Effect.mapError(stateError)),
  )
