# setup

The guided setup: makes this computer ready for the first project after one yes.

- `SetupInstaller`: installs git, the forge and the coding agents, with live progress.
- `GitInstaller`: finds and installs git.

- `ComputerSetupHandlers.ts`: handlers for `computerSetup.*`.

- Docs: [docs/setup.md](../../../../docs/setup.md).
- Writes to disk: No own writes (`GitInstaller` triggers Apple's CLT installer; `LocalForge` manages the Gitea binary/data).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
