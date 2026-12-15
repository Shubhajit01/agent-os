# git

Local git work. Port to the git CLI.

- `Git` (live: `GitCli`, the git CLI): find the repo root, HEAD and branch, remotes, push (never forced), a worktree per task
  (branch `agent-os/<task>`), changed files.
- `GitHttpAuth`: forge credentials for one git call, passed in the environment only.

- Slice: 3 (init: root, branch, remote, push), 6 (worktrees). Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: `GitCli` writes only through git itself,
  in the user's repo, for the calls above.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
