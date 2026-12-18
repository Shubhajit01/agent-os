# execution

Run tasks and keep the world in step.

- `Scheduler`: runs ready tasks with no command from the user; `wake`, `pause`, `resume`, `status`.
  Live: `SchedulerLive` (`live/`): a loop per project, a pass on wake and every 30 s, claims up to
  `execution.parallel`, applies the final change of each attempt, releases after an error
  after an agent error (fails at attempt 3), pauses the project on any other error (the device,
  not the task: no agent, sign-in, forge, git, disk).
- `TaskRunner`: one attempt of a claimed task (claims are columns of the task, via
  `ProjectStateStore.claim`).
- `Workspaces`: a git worktree of the project's repo per task, on branch `agent-os/<task>`.
- `Reconciler`: repair after a crash.

- Docs: [docs/plans/task-execution.md](../../../../docs/plans/task-execution.md), [docs/plans/review-and-merge.md](../../../../docs/plans/review-and-merge.md).
- Writes to disk: Not yet (no live Layer). Later: work trees in `~/.agent-os/work/`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
