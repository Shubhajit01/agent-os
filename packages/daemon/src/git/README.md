# git

Local git work. Port to the git CLI.

- `Git` (live: `GitCli`, the git CLI): find the repo root, HEAD and branch, remotes, push (never forced), a worktree per task
  (branch `agent-os/<task>`), changed files.
- `GitHttpAuth`: forge credentials for one git call, passed in the environment only.

- Docs: [docs/projects.md](../../../../docs/projects.md). Worktrees: [docs/plans/task-execution.md](../../../../docs/plans/task-execution.md).
- Writes to disk: `GitCli` writes only through git itself,
  in the user's repo, for the calls above.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
