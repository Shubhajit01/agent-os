# ledger

The append-only, hash-chained event log of a project, in SQLite (`<repo>/.agent-os/state.sqlite`).

- `EventLog`: the only write path (append, project, outbox rows: one transaction).
- `EventStore`: the `events` table. `KeyStore` and `Signer` go away (no signing in Phase 1).

- Slice: 3. Design: [docs/core-state.md](../../../../docs/core-state.md). Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Not yet (no live Layer).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
