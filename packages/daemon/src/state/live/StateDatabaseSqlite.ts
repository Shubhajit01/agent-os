import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-bun"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { Reactivity } from "effect/reactivity"
import { SqlClient } from "effect/sql"
import { DeviceGuard, Home } from "../../device/index.ts"
import { stateError } from "../Errors.ts"
import { MIGRATIONS } from "./migrations.ts"

/** The one SQLite file of this device, for all projects: `~/.agent-os/agent-os.sqlite`. */
export const STATE_FILE = "agent-os.sqlite"

/**
 * One client under two names: `SqlClient` for the tagged-template SQL, and `SqliteClient` for
 * Drizzle (`drizzle-orm/effect-sqlite-bun` asks for it). Both join the same transactions.
 */
const asBothClients = (client: SqliteClient.SqliteClient & SqlClient.SqlClient) =>
  Context.make(SqlClient.SqlClient, client).pipe(Context.add(SqliteClient.SqliteClient, client))

/**
 * The `SqlClient` (and the same `SqliteClient`) on `~/.agent-os/agent-os.sqlite`, opened once and shared by every Layer that
 * keeps state on this device (`ProjectStateStoreSqlite`, `DeviceIdentitySqlite`, `ProjectRegistrySqlite`,
 * `ForgeConnectionStoreSqlite`, the secret backend choice). On open: `DeviceGuard.allowWrite`,
 * mode 0600 (the -wal and -shm files follow it), WAL mode and a 5 s busy timeout (client options), foreign keys on, then `SqliteMigrator` runs `migrations.ts`. Before it migrates a
 * file that has data, it copies it with `VACUUM INTO agent-os.sqlite.before-<version>`.
 * `migrations` is for tests. Needs `Home`, `DeviceGuard`, `FileSystem` and `Path`.
 */
export const makeStateDatabaseSqlite = (migrations: typeof MIGRATIONS = MIGRATIONS) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const home = yield* Home
      const guard = yield* DeviceGuard
      const file = (yield* Path.Path).join(home.root, STATE_FILE)
      yield* guard.allowWrite(file)
      // Only this OS user may read the file. SQLite gives its -wal and -shm files the same mode.
      const fs = yield* FileSystem.FileSystem
      // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the file above
      yield* fs.writeFileString(file, "", { flag: "a", mode: 0o600 })
      // biome-ignore lint/plugin/fs-write-via-guard: guard.allowWrite checked the file above
      yield* fs.chmod(file, 0o600)
      // WAL mode is the client's default. The CLI and the daemon both open the file: a write
      // waits up to 5 s for the other's lock (the client's default too; set here to keep it).
      const sql = yield* SqliteClient.make({ filename: file, busyTimeout: "5 seconds" }).pipe(
        Effect.provide(Reactivity.layer),
      )
      yield* sql`PRAGMA foreign_keys = ON`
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
      return asBothClients(sql)
    }).pipe(Effect.mapError(stateError)),
  )

/** The state database with the shipped migrations. */
export const StateDatabaseSqlite = makeStateDatabaseSqlite()

/**
 * The state database at `filename` (default: in memory), with the shipped migrations, and no
 * guard: only for tests of the Layers that keep state in it.
 */
export const makeStateDatabaseForTests = (filename = ":memory:") =>
  Layer.effectContext(
    Effect.gen(function* () {
      const sql = yield* SqliteClient.make({ filename }).pipe(Effect.provide(Reactivity.layer))
      yield* sql`PRAGMA foreign_keys = ON`
      yield* SqliteMigrator.run({ loader: SqliteMigrator.fromRecord(MIGRATIONS) }).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
      )
      return asBothClients(sql)
    }).pipe(Effect.mapError(stateError)),
  )
