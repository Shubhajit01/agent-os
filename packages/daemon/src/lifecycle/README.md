# lifecycle

Start, stop and check the daemon process.

- `Lifecycle`: one daemon per home (pid file), shutdown on request or OS signal.
- `DaemonProcess`: start the daemon in the background (used by the CLI).
- `ToolProbe`: find tools on PATH for `doctor`.
- `DaemonHandlers.ts`: handlers for `daemon.status`, `daemon.shutdown`, `daemon.doctor`.
- `SetupDaemonHandlers.ts`: handlers of a daemon in setup mode: stop, doctor, `setup.status`, `setup.accept`.

- Docs: [docs/overview.md](../../../../docs/overview.md).
- Writes to disk: Yes: `LifecycleLive` (pid file), `DaemonProcessLive` (`daemon.log`).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
