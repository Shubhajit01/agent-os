# execution

Run tasks and keep the world in step.

- `Scheduler`: runs ready tasks with no command from the user; `wake`, `pause`, `resume`, `status`.
  Live: `SchedulerLive` (`live/`), a thin wrapper that sends events to two state machines of
  `effect-machine` (pinned; `live/SchedulerMachines.ts` holds the logic). The project run machine
  (Idle, Passing, Paused) runs a pass on start, on wake, after an attempt and every 30 s. A pass
  claims up to `execution.parallel` and starts an attempt machine for each claim. The attempt
  machine applies the change for how it ended: the final change; released (stopped, or an agent
  error before attempt 3); failed (agent error at attempt 3); released and the project paused
  (any other error: the device, not the task).
- `TaskRunner`: one attempt of a claimed task (claims are columns of the task, via
  `ProjectStateStore.claim`). Live: `TaskRunnerLive` (`live/`): work tree, the default agent
  (`workspace-write`), heartbeat raced with the turn, run log, then the checks (answer, criteria,
  clean tree, Conventional Commits, branch pushed at `HEAD`, diff against `writes`).
- `Workspaces`: a git worktree of the project's repo per task, on branch `agent-os/<task>`.
  Live: `WorkspacesLive` (`live/`): from the forge's base branch, or resumes a pushed task branch;
  the agent's git gets a credential helper scoped to the forge URL, never a token.
- `Reconciler`: repair after a crash.
- `RunHandlers.ts`: handlers for `RunRpcs` (`run.*`, `config.*`) and for `task.logs` of
  `TaskRpcs` (transport-free). `run.gitCredential` answers only while this device holds the claim,
  and only for the host of the project's forge.

- Docs: [docs/plans/task-execution.md](../../../../docs/plans/task-execution.md), [docs/plans/review-and-merge.md](../../../../docs/plans/review-and-merge.md).
- Writes to disk: `WorkspacesLive`: work trees in `~/.agent-os/work/<project>/<task>/` (through git;
  folders after `DeviceGuard.allowWrite`), and `.git/worktrees` of the user's repo.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
