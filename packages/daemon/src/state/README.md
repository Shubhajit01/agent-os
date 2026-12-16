# state

The Core state: plain SQLite tables in one file for all projects, `~/.agent-os/agent-os.sqlite`
(a `project_id` column on each row). Nothing in the clone.

- `ProjectStateStore`: one service with plain functions: `apply` a change, `transaction`, `claim`,
  `heartbeat`, `expireStale`, and the reads (ready tasks, history). Before a migration the
  live Layer copies the file; there is no backup service.

- Slice: 3. Design: [docs/core-state.md](../../../../docs/core-state.md). Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Live: `StateDatabaseSqlite` opens the file once, turns on foreign keys and WAL, copies it
  before a migration and runs `live/migrations.ts` (`SqliteMigrator`). It gives the `SqlClient`
  that every `*Sqlite` Layer uses: `ProjectStateStoreSqlite` here, and the device, project, forge and secret
  consent records in their features. `ProjectStateStoreSqlite` (`@effect/sql-sqlite-bun`). Rows: Effect Schemas in `live/rows.ts` that map rows to domain models,
  decoded with `SqlSchema`. `PlatformLive` wires `ProjectStateStoreSqlite` for slice 5. `deleteProjectState`
  deletes a project's rows; only `ProjectRegistry.forget` calls it, in its transaction.
- Writes to disk: Yes: `StateDatabaseSqlite` writes `~/.agent-os/agent-os.sqlite` and, before a
  migration, `agent-os.sqlite.before-<version>`, after `DeviceGuard.allowWrite`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
