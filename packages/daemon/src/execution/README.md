# execution

Run tasks and keep the world in step.

- `Scheduler`: runs ready tasks with no command from the user; `wake`, `pause`, `resume`, `status`.
- `TaskRunner`: one attempt of a claimed task (claims are columns of the task, via
  `ProjectStateStore.claim`).
- `Workspaces`: a git worktree of the project's repo per task, on branch `agent-os/<task>`.
- `Reconciler`: repair after a crash.

- Docs: [docs/plans/task-execution.md](../../../../docs/plans/task-execution.md), [docs/plans/review-and-merge.md](../../../../docs/plans/review-and-merge.md).
- Writes to disk: Not yet (no live Layer). Later: work trees in `~/.agent-os/work/`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
