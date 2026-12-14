# main

Composition root of the daemon: it wires the live Layers of all features.

- `PlatformLive`: device guard first, then the other services.
- `serveDaemon`, `runDaemon`: run the server until shutdown or a signal.

- Slice: 1, 2. Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: No (the services it wires do).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
