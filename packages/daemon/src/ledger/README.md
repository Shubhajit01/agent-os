# ledger

The signed, append-only event log of a project.

- `EventLog`: the only write path (sign, append, project).
- `EventStore` (per-event files on a ref), `KeyStore`, `Signer`.

- Slice: 3. Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Not yet (no live Layer).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
