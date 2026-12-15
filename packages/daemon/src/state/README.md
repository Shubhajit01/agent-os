# state

The Core state: plain SQLite tables in one file for all projects, `~/.agent-os/agent-os.sqlite`
(a `project_id` column on each row). Nothing in the clone.

- `Store`: one service with plain functions: `apply` a change, `transaction`, `claim`,
  `heartbeat`, `expireStale`, and the reads (ready tasks, history). Before a migration the
  live Layer copies the file; there is no backup service.

- Slice: 3. Design: [docs/core-state.md](../../../../docs/core-state.md). Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Not yet (no live Layer).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
