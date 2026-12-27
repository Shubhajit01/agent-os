# project

Projects on this device: `agent-os init`, the project list, forget.

- `Projects`: use case. `init` registers a repo and connects it to the forge (makes or picks
  the forge repo, adds the `agent-os` git remote, pushes the current branch). `list`, `get`,
  `forget` (`ProjectRegistry.forget`: the record and its Core state, in one transaction).
- `getMergedCodeOfDoneTasksWhileTheDaemonRuns`: each time a task merges, `Projects.getMergedCode` moves the
  user's folder forward to the merged code.
- `ProjectRegistry`: infra. the `projects` table of `~/.agent-os/agent-os.sqlite`, the local project record. Nothing in
  the repo clone.
- `Errors.ts`: init errors, each with the next step for the user.
- `ProjectHandlers.ts`: handlers for `project.*` RPCs (transport-free).
- `live/`: `ProjectsLive`, `ProjectRegistrySqlite`, and `ProjectLive` (wired on `GitCli`).

- Docs: [docs/projects.md](../../../../docs/projects.md).
- Writes to disk: only through SQLite: `ProjectRegistrySqlite` writes the `projects` table
  (`StateDatabaseSqlite` checks `DeviceGuard.allowWrite` when it opens the file).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
