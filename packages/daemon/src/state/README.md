# state

Read model built from events (SQLite).

- `Projector`: apply events, verify replay.
- `ProjectState`: queries (ready tasks, PR links).
- `Backup` (planned): copy of `state.sqlite` in `~/.agent-os/backups/<id>/`.

- Slice: 3. Design: [docs/core-state.md](../../../../docs/core-state.md). Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Not yet (no live Layer).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
