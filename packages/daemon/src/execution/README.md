# execution

Run tasks and keep the world in step.

- `TaskRunner`, `Scheduler`: run tasks (claims are columns of the task, via `ProjectStateStore.claim`).
- `Reconciler`: repair after a crash.

- Docs: [docs/plans/task-execution.md](../../../../docs/plans/task-execution.md), [docs/plans/review-and-merge.md](../../../../docs/plans/review-and-merge.md).
- Writes to disk: Not yet (no live Layer).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
