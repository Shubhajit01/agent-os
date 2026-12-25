# rpc

Transports for the daemon's local API. Handlers are not here: they stay in their feature and every transport serves the same ones.

- `DaemonClient`: the client interface the CLI uses.
- `DaemonClientUnixSocket`, `DaemonServerUnixSocket`: Unix socket (CLI).
- `DaemonServerWebSocket`: the local GUI on `127.0.0.1` (sign-in: [gui/README.md](../gui/README.md)). Later: `...WebRtc` (Phase 2).
- `DaemonHandlersForEveryTransport`: the handlers every transport serves.

- Docs: [docs/overview.md](../../../../docs/overview.md).
- Writes to disk: No.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
