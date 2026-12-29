# Execution

The daemon runs the ready tasks of a planned requirement with an agent. The user only gives
requirements: after `req plan` ([planning.md](planning.md)), tasks start on their own. Each task
ends at a pushed branch `agent-os/<task>` in the forge, with status `verified`. The `PullRequestSync`
opens its PR and merges it ([review.md](review.md)). A dependent task starts only when its
provider is `done` (merged).

## What the user does

| Command                                    | RPC                                   | What happens                                                                                                 |
| ------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| none                                       |                                       | Ready tasks start on their own after `req plan`                                                              |
| `agent-os scheduler` or `scheduler status` | `scheduler.status`                    | Paused or not and why, the limit, the attempts in flight, review                                             |
| `agent-os scheduler pause`, `resume`       | `scheduler.pause`, `scheduler.resume` | A safety stop: no new claims; attempts in flight are released. `resume` also ends the wait for a usage limit |
| `agent-os settings`                        | `settings.get`                        | The settings of this device                                                                                  |
| `agent-os settings set <key> <value>`      | `settings.set`                        | Change a setting, such as `execution.parallel`                                                               |
| `agent-os tasks`                           | `task.list`                           | Each task with its attempt number and its last note                                                          |
| `agent-os tasks retry <task>`              | `task.retry`                          | Plans a failed task again                                                                                    |
| `agent-os logs <task> [-a <n>]`            | `task.logs`                           | Past lines of an attempt (the last by default), then live lines                                              |
| `agent-os git-credential` (git only)       | `task.gitCredential`                  | The credential helper of a task's work tree                                                                  |

The RPC groups are `SchedulerRpcs`, `SettingsRpcs` and `TaskRpcs` (`packages/protocol`).

## Rules

| #   | Topic                     | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | Start                     | Runs start on their own. The daemon starts one project run machine (XState) per project and wakes it on each task change (`req plan`, an attempt ends). `scheduler pause` is a safety stop, kept in memory only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| D2  | Where the agent works     | A git worktree of the user's clone, one per task, in `~/.agent-os/work/<project>/<task>/` on branch `agent-os/<task>`. No second clone. A task branch that is already pushed is resumed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D3  | When a dependency is met  | When the provider is `done` (its PR merged). The dependent task starts from the forge's base branch. No stacked branches.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D4  | Who commits               | The runner, not the agent: after the turn it commits every file that `.gitignore` does not leave out (`Git.commitAllChanges`) and pushes. New files that look like secrets stay out; the prompt and the PR text say so. It runs no git hook: the agent may have changed them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D5  | Acceptance criteria       | The agent's final answer has the schema `RunOutcome`: `outcome` (`changed`, `no-change`, `failed`), a short summary, one line per criterion in the same order (`met`, `evidence`; not its text, which the task has), and for `changed` a `pullRequestTitle` (Conventional Commits; else the runner uses `chore: ` and the title of the task). Then the diff check (below).                                                                                                                                                                                                                                                                                                                                                                                   |
| D6  | Settings                  | `execution.parallel` (default 2, minimum 1) attempts per device; `execution.leaseSeconds` (300, minimum 30); `execution.heartbeatSeconds` (60, minimum 5). Rows in the `settings` table. The `review.*` keys are for the `PullRequestSync` ([review.md](review.md)); `alerts.desktop` (`notChosen`, `on`, `off`) is for the desktop alerts ([gui.md](gui.md)); `log.keptForMinutes` is for the daemon's log ([daemon-log.md](daemon-log.md)).                                                                                                                                                                                                                                                                                                                |
| D7  | Retries                   | An agent error (`AgentStartError`, `AgentProtocolError`) plans the task again (`task.attempt.failed`); the third such attempt fails it. A pause or a daemon stop does not count. Any other error is of the device: the task is released and the project pauses with the reason.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| D8  | Run logs                  | JSONL files `~/.agent-os/runs/<project>/<task>/<attempt>.jsonl`. The daemon deletes logs older than 14 days at start and then each day.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| D9  | Where R4 and R5 run       | In TypeScript with `TaskGraph.keepReadyTasksWithNoConflict`. The Store gives the R1 to R3 candidates and the tasks in flight. `claim` checks R4 again in its transaction.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D10 | `claimed` to `running`    | The change `task.started {task, attempt}` when the agent session opens.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| D11 | Footprint growth          | The change `task.footprint.grown {task, paths}` when the diff writes outside `writes` and no task in flight has a conflict. Else the attempt fails with the extra paths.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D12 | Repair                    | A small mistake goes back to the agent once, in the same session: an answer that is not a `RunOutcome`, a wrong number of criteria lines, `changed` with no changed file or the reverse, a conflict not resolved, a git repository inside, a failed check (D13). The agent still has its context, so this costs much less than a new attempt. The second time, the attempt ends as in "Outcomes". Not sent back: the agent gave up, a criterion is not met, only secrets changed.                                                                                                                                                                                                                                                                            |
| D13 | Install and checks        | The daemon runs the install command before the agent and the check commands after its answer, so the agent spends no tokens on them. Only commands that the user confirmed for the project (`CommandsOfProjects`). See "Install and checks" below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D14 | Token limit of an attempt | The setting `execution.attemptTokenLimit` (default 5000000, or `noLimit`) is the most tokens that one attempt may use, without the tokens that the agent read from its cache. Each time the agent reports usage, the runner compares it with the limit. At the limit the turn is stopped, the unfinished work is kept as for any stopped attempt, and the task fails. A turn that ends before the limit is checked as always. Tokens, not money: Claude Code sends its cost only at the end of a turn and Codex sends none, but both send tokens for each model call. The number is a guard against a runaway attempt, chosen with no real data yet; change it when the Spending page shows what a normal attempt uses. "Try again" can use the limit again. |

Git access for the agent (the runner itself merges the base branch for a conflict, see [review.md](review.md)): the agent process gets git config in its environment
(`GIT_CONFIG_COUNT`) that names a credential helper for the forge URL only: `agent-os
git-credential`. The helper asks the daemon (`task.gitCredential`), which answers only while this
device holds the claim of the task, and only for the host of the project's forge. The token is not
in the URL, the environment, the prompt or the logs. The forge's branch protection on `main` stops
a push there.

## Services

| Service              | Feature     | What it does                                                                                                                                                    |
| -------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Scheduler`          | `execution` | `wake`, `pause`, `resume`, `status`, `claimAndStartReadyTasks`. Live: `SchedulerLive`, a thin wrapper of the machines                                           |
| `TaskRunner`         | `execution` | `run(project, task)` gives an `AttemptOutcome`. It applies no final change: the scheduler does                                                                  |
| `TaskWorktrees`      | `execution` | `prepare(project, task)` gives a worktree on `agent-os/<task>` and the credential env; `remove`; `removeLeftoverWorktrees`                                      |
| `RunLog`             | `agent`     | `write`, `follow`, `attempts`, `prune`. Live: `RunLogFile`                                                                                                      |
| `CommandsOfProjects` | `project`   | `stateOf`, `confirm`, `confirmedCommandsOf`. Live: `CommandsOfProjectsSqlite`                                                                                   |
| `Settings`           | `settings`  | `get`, `set` of typed keys (`DeviceSettings`, a Schema per key). Live: `SettingsSqlite`                                                                         |
| `Git`                | `git`       | `fetch`, `addWorktree`, `removeWorktree`, `mergeWithoutCommit`, `newFiles`, `undoChangesNotStaged`, `commitAllChanges`, `push`, `diffNames`, `log`, `mergeBase` |
| `ProjectStateStore`  | `state`     | `readyTasks` (R1 to R5), `claim`, `extendClaim`, `releaseTasksWithExpiredClaims`, `releaseTasksOfStoppedDaemon`, `task.started`, `task.footprint.grown`         |
| `AgentRuntime`       | `agent`     | `workspace-write` access in the worktree, an `outputSchema` for the final answer, extra env for the process                                                     |

## Ready rule

`t` is ready if and only if:

- R1 `t` is `planned`.
- R2 each dependency `s → t` is met (`s` is `done`).
- R3 no open discussion names `t`.
- R4 no task in flight (`claimed` to `in_review`) has a conflict (`⟂`) with `t`.
- R5 no older ready task has a conflict with `t`.

In plain words: two tasks that touch the same files (or one changes a contract that the other
uses) never run at the same time. R4 waits for the running one to finish. R5 lets the older task go
first, so a big task is not passed over forever. R4 needs no test of the graph order: R2 makes
every ancestor `done`, so no ancestor is in flight. There is no deadlock: a task in flight waits for
nothing in the graph.

## State machine

The scheduler is one XState machine for each project, in
`packages/daemon/src/execution/live/ProjectRunMachine.ts`. `SchedulerLive` starts one actor for
each project, sends it `Wake`, `Pause` and `Resume`, and gives it the round as Effect code. Each
attempt runs in the background, outside the machine, and sends `Wake` (or `DeviceProblem`) when it
ends.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> CheckingPullRequestsAndStartingReadyTasks
  state CheckingPullRequestsAndStartingReadyTasks {
    [*] --> NoWakeDuringRound
    NoWakeDuringRound --> WokenDuringRound: Wake, Resume
  }
  CheckingPullRequestsAndStartingReadyTasks --> WaitingForWork: round done
  CheckingPullRequestsAndStartingReadyTasks --> CheckingPullRequestsAndStartingReadyTasks: round done (woken during it)
  CheckingPullRequestsAndStartingReadyTasks --> Paused: round done (forge access lost)
  WaitingForWork --> CheckingPullRequestsAndStartingReadyTasks: Wake, Resume, after review.pollSeconds
  CheckingPullRequestsAndStartingReadyTasks --> Paused: Pause, DeviceProblem
  WaitingForWork --> Paused: Pause, DeviceProblem
  Paused --> CheckingPullRequestsAndStartingReadyTasks: Resume
```

- One round (`checkPullRequestsThenStartReadyTasks`): the `PullRequestSync` checks the PRs
  ([review.md](review.md)), then `releaseTasksWithExpiredClaims`, `readyTasks` and `claim` while
  fewer than `execution.parallel` attempts run on this device, with one attempt for each claim.
  Rounds run one at a time over all projects. A wake during a round goes to `WokenDuringRound`,
  so one more round runs right after it and no wake is lost.
  A task whose claim expired while its attempt still runs is not claimed until that attempt ends.
- In `WaitingForWork` the next round starts after `review.pollSeconds` (default 30) with no wake.
- `Pause` (the user) stops the attempts of the project. `DeviceProblem` (from an attempt) and a
  lost forge access let an agent that already works run on to its end. In `Paused` no round runs and
  no agent starts until `Resume`: a `claimed` task whose agent has not started goes back to
  `planned` (`stopAttemptsWhoseAgentHasNotStarted`).
- Two tasks that start at the same moment fetch the same base branch into the same clone. Git lets
  only one of them move the ref ("cannot lock ref"), so `Git.fetch` tries again for about 3 seconds. This
  error pauses the project only if the ref stays held.

An attempt runs `TaskRunner.runAttempt`, applies the change for how it ended, and wakes the project
or not. After an error the retry waits for the next round.

## Start after a crash

At daemon start, before the first round of a project, `SchedulerLive` recovers it
(`recoverFromStoppedDaemon`):

1. `releaseTasksOfStoppedDaemon` applies `task.released` to each `claimed` or `running` task, with
   the note "the daemon stopped". Only one daemon runs per home, so these claims
   belong to a daemon that crashed. The tasks do not wait for the lease to end.
2. `removeLeftoverWorktrees` removes the work trees that remain of `done`, `failed` and `discarded`
   tasks. A released task keeps its work tree: `prepare` replaces it at the next attempt.

A failure here is only logged: the rounds still start.

| End                       | Change                                                           | Wakes the project |
| ------------------------- | ---------------------------------------------------------------- | ----------------- |
| Ran to its end            | The final change of the outcome (below)                          | yes               |
| Stopped (pause or daemon) | `task.released` (note `stopped`)                                 | yes               |
| `ClaimLost`               | none (another device or `releaseTasksWithExpiredClaims` took it) | yes               |
| Agent error, 1st or 2nd   | `task.attempt.failed` (note: the error)                          | no                |
| Agent error, 3rd          | `task.failed` (note: `attempt <n>: ` and the error)              | no                |
| Any other error (device)  | `DeviceProblem` to the machine first, then `task.released`       | no                |

A daemon stop stops every attempt first and waits, so their tasks are released.

## One attempt

```mermaid
sequenceDiagram
  participant AM as Attempt (background)
  participant T as TaskRunner
  participant W as TaskWorktrees
  participant G as Git
  participant A as AgentRuntime
  participant L as RunLog
  participant S as ProjectStateStore
  AM->>T: run(project, task)
  T->>W: prepare(project, task)
  W->>G: fetch; addWorktree agent-os/<task> (user's clone)
  opt install command confirmed (D13)
    T->>T: run it in the worktree, undo its file changes
  end
  T->>S: tasks(project): how many tasks need this task's contracts
  T->>T: sessionModelRequestFor(agent.modelSettings, attempt facts)
  T->>A: open(launch, worktree, workspace-write, credential env, model)
  T->>S: apply task.started {task, attempt}
  par heartbeat
    T->>S: heartbeat(task) (lost lease: ClaimLost)
  and agent turn
    T->>A: prompt(task spec and criteria, outputSchema RunOutcome)
    A-->>L: write(task, attempt, update) per AgentUpdate
  end
  T->>G: commitAllChanges, fetch base branch, mergeBase, log, diffNames, push agent-os/<task>
  T->>T: checks: the answer, the criteria, diff check
  opt checks confirmed (D13)
    T->>T: run each one in the worktree, undo its file changes
  end
  opt a small mistake (D12), once
    T->>A: prompt(the problem), same session
    T->>T: commit, push and checks again
  end
  T->>W: remove(worktree)
  T-->>AM: AttemptOutcome
  AM->>S: apply task.verified | task.done | task.failed
```

The model of the attempt: with Auto, the tier comes from the task's `complexity`, at least
`everyday` when the task `alters` a contract on `main` or 3 tasks need its contracts, and one tier
up after a failed attempt, a retry by the user or a rework round. The effort never goes above the limit.
A model or an effort limit that the user chose in the requirement replaces the agent's setting.
The daemon log line "Agent ... started" names the model, effort and tier. Rules:
[plans/model-routing.md](plans/model-routing.md).

### Install and checks

The commands belong to the project: one install command (or none) and a list of checks, each one a line for the
shell. `project.commands` gives the confirmed ones. Until the user confirms, it gives the ones that
`package.json` and the lock file suggest, and the daemon runs none: then the agent installs and tests on its own.
`project.confirmCommands` saves exactly the commands that the user saw (the `project_commands` table).

- **Safety.** The commands run code that the agent wrote, as the agent's own commands do. So they come from the state database
  and never from the work tree, and they do not get the credential helper of the work tree.
- **Install** runs before the agent, when the task is `claimed`. If it fails, the agent still starts and gets the last lines: only
  it can say if the task needs the dependencies. With files in conflict it does not run: the prompt asks the agent to run it
  after the conflict is resolved.
- **Checks** run after the diff check, all of them, also when one failed. The last 80 lines of each failed check go back as
  the one repair (D12). If a check fails again, the task fails, and its work stays on the branch. A `no-change` answer runs no checks.
- **A conflict that code solved alone** ([review.md](review.md)) runs them too. If a check fails, an agent starts and gets the failure.
- **Files.** After each command, the runner undoes its changes to files that git tracks and removes the new files that
  `.gitignore` does not leave out (`Git.undoChangesNotStaged`). So `node_modules` stays, and a coverage report does not get into the PR.
- **Limits.** 10 minutes for the install, 15 for each check. Then the command and all processes that it started stop. The heartbeat
  runs during the commands. `CI=true` is set, so that no tool waits for a person.

Known limits: a check that already fails on the base branch fails for each task. A file that the install makes, that the checks
need and that `.gitignore` does not name, is gone when the checks run: add it to `.gitignore`.

### Outcomes

A small mistake (D12) gives its outcome only after the repair did not help.

| Case                                                    | Change                                | Notes                                           |
| ------------------------------------------------------- | ------------------------------------- | ----------------------------------------------- |
| `changed`, all criteria met, diff check passes, pushed  | `task.verified` (with the PR text)    | Branch `agent-os/<task>` in the forge           |
| `no-change`, all criteria met, empty diff               | `task.done` (no PR)                   |                                                 |
| `failed`, or a criterion not met                        | `task.failed` (note: the criteria)    | The work is on the branch; see Retry            |
| Diff writes a path that conflicts with a task in flight | `task.failed` (note: the paths)       | D11                                             |
| Diff writes extra paths with no conflict                | `task.footprint.grown`, then as above | D11                                             |
| `changed` with no changed file, or the reverse          | `task.failed` (note: what is wrong)   |                                                 |
| A conflict not resolved, or a git repository inside     | `task.failed` (note: the paths)       | Nothing is committed                            |
| A check of the project fails (D13)                      | `task.failed` (note: the checks)      | The work is on the branch                       |
| The attempt uses as many tokens as its limit (D14)      | `task.failed` (note: the limit)       | The work is on the branch, if no merge was open |
| Agent start or protocol error                           | `task.attempt.failed`                 | `task.failed` at the third one (D7)             |
| The agent reached its usage limit                       | `task.released`                       | No task starts until it resets (below)          |
| No agent, sign-in needed, git, forge or disk error      | `task.released`, the project pauses   | `scheduler status` shows the reason (D7)        |

The reason is a `PauseReason`: `PausedByUser` (`scheduler.pause`), or `PausedByError` with the
error's tag as `errorCode`, its text as `message` and, when an attempt met the error, its `task`. The CLI prints the code and the text; the GUI
names the task and the codes it knows in plain words (`pausedProjects`), and shows the text of any
other.

### The usage limit is reached

The agent refuses a prompt because the limit of the account is reached (`AgentUsageLimitReached`: a plan
limit or a spend limit). This is not an error of the task or of the device, and it ends by itself:

- The limit belongs to the account, so no project starts a task (`UsageLimitWait` in `SchedulerStatus`,
  in memory of `SchedulerLive`). The projects are not paused: rounds still check and merge PRs.
- `triesAgainAt` is the reset time that the agent gives, at least 1 minute from now, or 30 minutes when it gives
  none. The first round after it starts tasks. If the limit is still reached, the wait starts again.
- `scheduler resume` ("Try now" in the GUI) ends the wait at once, for a user who bought more usage.
- After a daemon restart the wait is not known: one attempt meets the limit again.
- A chat turn or a plan that meets the limit fails with the same error, and the user tries it again.

### Retry a failed task

`task.retry` (the GUI's "Try again", `agent-os tasks retry TASK-12`) applies `task.retried`: the task is
`planned` again, its requirement is `planned` again, and the project wakes.

- It is the same task, with the same number, branch and PR (invariant 4). The next attempt resumes the branch,
  and its prompt has the note of the last `task.failed`.
- The limits start again: 3 failed attempts (`failed_attempts` is 0 again) and `MAX_REWORK_ROUNDS`.
  `attempts` itself only grows, because it names the run logs.
- A PR that a person closed opens again at the start of the attempt, before the agent ([review.md](review.md), R15).
- Refused (`TaskCannotBeRetried`) when the requirement was replaced or cancelled, or when another task
  provides one of its contracts now.

### An attempt that stops before its end

A pause, a daemon stop, the usage limit, the token limit of the attempt (D14) or an agent error can stop the agent in the middle of its work. The runner
then commits and pushes what is there (`keepUnfinishedWork`, 10 seconds at most), so the next attempt does not pay for it
again. Its prompt says that the branch has unfinished work. Not kept: work after a lost claim (the branch is not ours any
more), an open merge, and all work when the daemon crashes.

### Diff check

Known limits: a task push runs no git hooks, so Git LFS does not upload the large files of a task. A binary file with an
open conflict has no conflict marks, so it is committed as it is on the task's branch.

The diff and the commit check start at the fork point of `HEAD` from the base branch as the forge
has it after the turn (`fetch`, then `mergeBase`). So a base branch that the agent merged in does
not count as its work.

1. Each changed path must be in `writes` (prefix match, `pathsOverlap`). Append files are exempt.
2. An extra path: if no task in flight writes it or alters it, grow the footprint (D11). Else fail.
3. A new file named like a contract that another task `provides` fails (a stub or a copy).

## Logs

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant L as RunLog
  U->>CLI: agent-os logs tsk_...
  CLI->>D: task.logs {project, task, attempt?}
  D->>L: follow(task, attempt or the last)
  L-->>D: past lines, then live lines
  D-->>CLI: stream RunLogLine
  Note over L: the stream ends when the attempt ends
```

## What the agent can get wrong

| Error                        | Effect                                     | Found by                                                                      |
| ---------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------- |
| `writes` too large           | less parallel                              | V7 limits folders; a lint warns                                               |
| `writes` too small           | unsafe parallel                            | diff check: grow the footprint when there is no conflict; else the task fails |
| missing `needs`              | the agent may write its own copy or a stub | diff check: a new file for a contract that another task provides fails        |
| wrong contract name          | V2 fails                                   | `InvalidPlan` with close names; the agent repairs it once                     |
| `provides` that nobody needs | wrong name later                           | warning; `tasks` shows it                                                     |
| missing `alters`             | broken `main` after both merge             | rebase and checks on `main` before each merge ([review.md](review.md))        |

## Later in this area

- Start dependents before `done` (stacked branches on a mergeable provider PR) if waiting for merges is too slow.
- A lint from git history: warn when two parallel tasks write files that often change together.
- A hold in `in_review` has no time limit. Show a warning after an age limit.
- Contracts are the stable identity across a re-plan. A split gives the parent's facts to the children. A new provider takes over the contracts of a failed task.
- A setting to keep a project paused after a daemon restart.
