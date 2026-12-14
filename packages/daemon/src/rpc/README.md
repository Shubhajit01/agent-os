# rpc

Transports for the daemon's local API. Handlers are not here: they stay in their feature and every transport serves the same ones.

- `DaemonClient`: the client interface the CLI uses.
- `DaemonClientUnixSocket`, `DaemonServerUnixSocket`: Unix socket (CLI). Later: `...WebSocket` (local GUI), `...WebRtc` (Phase 2).

- Slice: 1. Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: No.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
