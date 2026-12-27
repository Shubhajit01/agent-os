# execution

Run tasks and keep the world in step.

- `Scheduler`: runs ready tasks with no command from the user; `wake`, `pause`, `resume`, `status`.
  Live: `SchedulerLive` (`live/`) starts one XState actor of `live/ProjectRunMachine.ts`
  (`xstate`, pinned) per project and sends it Wake, Pause and Resume. The machine
  (CheckingPullRequestsAndStartingReadyTasks, WaitingForWork, Paused) runs a round on start, on
  wake and every `review.pollSeconds`: check the PRs, then claim up to `execution.parallel` ready
  tasks. Each attempt runs in the background (`live/TaskAttempts.ts`) and applies the change for
  how it ended: the final change; released (stopped); planned again after an agent error, failed
  (at the third agent error); released and the project paused (any other error: the device, not
  the task). The user's pause stops the attempts of the project.
- `TaskRunner`: one attempt of a claimed task (claims are columns of the task, via
  `ProjectStateStore.claim`). Live: `TaskRunnerLive` (`live/`): work tree, the default agent
  (`workspace-write`), heartbeat raced with the turn, run log, then it commits and pushes the
  work, and checks it (answer, criteria, diff against `writes`). `live/runProjectCommand.ts` runs the
  confirmed install command before the agent and the confirmed checks last (D13).
- `TaskWorktrees`: a git worktree of the project's repo per task, on branch `agent-os/<task>`.
  Live: `TaskWorktreesLive` (`live/`): from the forge's base branch, or resumes a pushed task branch;
  the agent's git gets a credential helper scoped to the forge URL, never a token.
- `PullRequestSync`: opens, checks and merges PRs; runs in each round of the scheduler.
- `SchedulerHandlers.ts`: handlers for `SchedulerRpcs` (`scheduler.status`, `pause`, `resume`).
- `TaskAttemptHandlers.ts`: handlers for `TaskRpcs` (`task.logs`, `task.gitCredential`).
  `task.gitCredential` answers only while this device holds the claim, and only for the host of
  the project's forge. Both handler files are transport-free.

- Docs: [docs/execution.md](../../../../docs/execution.md), [docs/review.md](../../../../docs/review.md).
- Writes to disk: `TaskWorktreesLive`: work trees in `~/.agent-os/work/<project>/<task>/` (through git;
  folders after `DeviceGuard.allowWrite`), and `.git/worktrees` of the user's repo.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
