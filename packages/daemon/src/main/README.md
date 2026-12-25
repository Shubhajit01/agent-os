# main

Composition root of the daemon: it wires the live Layers of all features.

- `PlatformLive`: device guard first, then the other services.
- `serveDaemon`, `runDaemon`: run the server until shutdown or a signal.
- `serveDaemonWithSetupMode`: with `--setup` and no home folder, the setup daemon first, then the
  full daemon in the same process. The GUI server and its sessions live for the whole process.

- Docs: [docs/overview.md](../../../../docs/overview.md).
- Writes to disk: No (the services it wires do).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
