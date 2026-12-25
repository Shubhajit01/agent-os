# permission

What agents may do in each project: the autonomy level, the rules the user gave, and the tool
calls that wait for the user.

- `Permissions`: `answererForAttempt` (the answerer that the task runner gives to
  `AgentRuntime.open`), `overview`, `answer`, `revoke`, `autonomyOf`, `setAutonomy`. Each tool
  call is decided by `decideToolCall` in `@agent-os/domain`.

- Docs: [docs/plans/local-gui.md](../../../../docs/plans/local-gui.md), "Permissions (PR 8)".
- Live: none yet.
- Writes to disk: none yet. The live Layer will write the `permission_rules` and
  `project_autonomy` tables (SQLite), through `SqlClient`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
