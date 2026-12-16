# execution

Run tasks and keep the world in step.

- `TaskRunner`, `Scheduler`: run tasks (claims are columns of the task, via `ProjectStateStore.claim`).
- `Reconciler`: repair after a crash.

- Slice: 6, 7. Plan: [docs/daemon-plan.md](../../../../docs/daemon-plan.md).
- Writes to disk: Not yet (no live Layer).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
