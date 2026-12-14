# project

Projects on this device: `agent-os init`, the project list, forget.

- `Projects`: use case. `init` registers a repo and connects it to the forge (makes or picks
  the forge repo, adds the `agent-os` git remote, pushes the current branch). `list`, `get`,
  `forget`.
- `ProjectStore`: infra. `<repo>/.agent-os/project.json` (the local project record) and the
  links in `~/.agent-os/projects/`.
- `Errors.ts`: init errors, each with the next step for the user.
- `ProjectHandlers.ts`: handlers for `project.*` RPCs (transport-free).
- `live/`: `ProjectsLive`, `ProjectStoreLive`, and `ProjectLive` (wired on `GitCli`).

- Slice: 3 part 1. The signed ledger (part 2) adds its steps to `init` later. Plan:
  [docs/daemon-plan.md](../../../../docs/daemon-plan.md), "Slice 3 part 1: init a project".
- Writes to disk: Yes: `ProjectStoreLive` writes `project.json`
  through the project link, after `DeviceGuard.allowWrite`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
