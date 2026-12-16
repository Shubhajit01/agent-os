# project

Projects on this device: `agent-os init`, the project list, forget.

- `Projects`: use case. `init` registers a repo and connects it to the forge (makes or picks
  the forge repo, adds the `agent-os` git remote, pushes the current branch). `list`, `get`,
  `forget` (the record and, through `Store.forgetProject`, the Core state, in one transaction).
- `ProjectStore`: infra. the `projects` table of `~/.agent-os/agent-os.sqlite`, the local project record. Nothing in
  the repo clone.
- `Errors.ts`: init errors, each with the next step for the user.
- `ProjectHandlers.ts`: handlers for `project.*` RPCs (transport-free).
- `live/`: `ProjectsLive`, `ProjectStoreSqlite`, and `ProjectLive` (wired on `GitCli`).

- Slice: 3 part 1. The Core state adds no step to `init`. Plan:
  [docs/daemon-plan.md](../../../../docs/daemon-plan.md), "Slice 3 part 1: init a project".
- Writes to disk: only through SQLite: `ProjectStoreSqlite` writes the `projects` table
  (`StateDatabaseSqlite` checks `DeviceGuard.allowWrite` when it opens the file).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
