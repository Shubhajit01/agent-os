# permission

What agents may do in each project: the autonomy level, the rules the user gave, and the tool
calls that wait for the user.

- `Permissions`: `answererForAttempt` (the answerer that the task runner gives to
  `AgentRuntime.open`), `overview`, `answer`, `revoke`, `autonomyOf`, `setAutonomy`. Each tool
  call is decided by `decideToolCall` in `@agent-os/domain`.

- `PermissionHandlers.ts`: handlers for `PermissionRpcs`, transport-free.

- Docs: [docs/permissions.md](../../../../docs/permissions.md).
- Live: `PermissionsSqlite` (`live/`): rules and levels in the state database, waiting requests in
  memory.
- Writes to disk: the `permission_rules` and `project_autonomy` tables (SQLite), through
  `SqlClient`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
