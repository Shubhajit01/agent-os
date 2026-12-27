# git

Local git work. Port to the git CLI.

- `Git` (live: `GitCli`, the git CLI): find the repo root, HEAD and branch, the project ID saved in the repo, push to a URL (never
  forced), fetch one branch, the commit of a forge branch, a work tree per task (branch
  `agent-os/<task>`), and in a work tree: clean or not, changed paths, commits since a base,
  undo of what a command changed (`undoChangesNotStaged`), and a commit of all changes (`commitAllChanges`: secret files stay out; an open conflict or a git
  repository inside fails).
- `GitHttpAuth`: forge credentials for one git call, passed in the environment only.

- Docs: [docs/projects.md](../../../../docs/projects.md). Worktrees: [docs/execution.md](../../../../docs/execution.md).
- Writes to disk: `GitCli` writes only through git itself, in the user's repo (refs under
  `refs/agent-os/`, `.git/worktrees`, branches `agent-os/<task>`) and in the work trees it adds.
  When a task is merged, also the user's open branch and its files
  (`moveOpenBranchForward`); never a file with work that is not committed.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
