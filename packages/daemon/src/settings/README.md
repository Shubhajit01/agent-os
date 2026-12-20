# settings

Device settings that the user can change (`agent-os settings`).

- `Settings`: `get`, `set` of `DeviceSettings` keys, each with its own schema and default.
- `SettingsHandlers.ts`: handlers for `SettingsRpcs` (`settings.get`, `settings.set`), transport-free.

- Docs: [docs/plans/task-execution.md](../../../../docs/plans/task-execution.md) (D6).
- Live: `SettingsSqlite` (`live/`): the `settings` table of the state database; defaults for keys
  with no row.
- Writes to disk: the `settings` table (SQLite), through `SqlClient`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
