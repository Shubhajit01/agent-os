# Execution

The daemon runs the ready tasks of a planned requirement with an agent. The user only gives
requirements: after `req plan` ([planning.md](planning.md)), tasks start on their own. Each task
ends at a pushed branch `agent-os/<task>` in the forge, with status `verified`. Pull requests and
merges come with the `Reconciler` ([plans/review-and-merge.md](plans/review-and-merge.md)). A
dependent task starts only when its provider is `done` (merged), so until the `Reconciler` exists
only the tasks with no dependency run.

## What the user does

| Command                                    | RPC                                   | What happens                                                     |
| ------------------------------------------ | ------------------------------------- | ---------------------------------------------------------------- |
| none                                       |                                       | Ready tasks start on their own after `req plan`                  |
| `agent-os scheduler` or `scheduler status` | `scheduler.status`                    | Paused or not and why, the limit, the attempts in flight, review |
| `agent-os scheduler pause`, `resume`       | `scheduler.pause`, `scheduler.resume` | A safety stop: no new claims; attempts in flight are released    |
| `agent-os settings`                        | `settings.get`                        | The settings of this device                                      |
| `agent-os settings set <key> <value>`      | `settings.set`                        | Change a setting, such as `execution.parallel`                   |
| `agent-os tasks`                           | `task.list`                           | Each task with its attempt number and its last note              |
| `agent-os logs <task> [-a <n>]`            | `task.logs`                           | Past lines of an attempt (the last by default), then live lines  |
| `agent-os git-credential` (git only)       | `task.gitCredential`                  | The credential helper of a task's work tree                      |

The RPC groups are `SchedulerRpcs`, `SettingsRpcs` and `TaskRpcs` (`packages/protocol`).

## Rules

| #   | Topic                    | Rule                                                                                                                                                                                                                                                                                            |
| --- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Start                    | Runs start on their own. The daemon starts one project run machine per project and wakes it on each task change (`req plan`, an attempt ends). `scheduler pause` is a safety stop, kept in memory only.                                                                                         |
| D2  | Where the agent works    | A git worktree of the user's clone, one per task, in `~/.agent-os/work/<project>/<task>/` on branch `agent-os/<task>`. No second clone. A task branch that is already pushed is resumed.                                                                                                        |
| D3  | When a dependency is met | When the provider is `done` (its PR merged). The dependent task starts from the forge's base branch. No stacked branches.                                                                                                                                                                       |
| D4  | Who commits              | The agent commits and pushes, with Conventional Commits messages. The runner checks: clean tree, the forge branch is the worktree `HEAD`, the commit messages pass the rules.                                                                                                                   |
| D5  | Acceptance criteria      | The agent's final answer has the schema `RunOutcome`: `outcome` (`changed`, `no-change`, `failed`), a summary, one line per criterion (`met`, `evidence`), and for `changed` a `pullRequestTitle` (Conventional Commits). Then the diff check (below).                                          |
| D6  | Settings                 | `execution.parallel` (default 2, minimum 1) attempts per device; `execution.leaseSeconds` (300, minimum 30); `execution.heartbeatSeconds` (60, minimum 5). Rows in the `settings` table. The `review.*` keys are for the `Reconciler` ([plans/review-and-merge.md](plans/review-and-merge.md)). |
| D7  | Retries                  | An agent error (`AgentStartError`, `AgentProtocolError`) releases the task; at attempt 3 it fails. Any other error is of the device: the task is released and the project pauses with the reason.                                                                                               |
| D8  | Run logs                 | JSONL files `~/.agent-os/runs/<project>/<task>/<attempt>.jsonl`. The daemon deletes logs older than 14 days at start and then each day.                                                                                                                                                         |
| D9  | Where R4 and R5 run      | In TypeScript with `TaskGraph.admitReady`. The Store gives the R1 to R3 candidates and the tasks in flight. `claim` checks R4 again in its transaction.                                                                                                                                         |
| D10 | `claimed` to `running`   | The change `task.started {task, attempt}` when the agent session opens.                                                                                                                                                                                                                         |
| D11 | Footprint growth         | The change `task.footprint.grown {task, paths}` when the diff writes outside `writes` and no task in flight has a conflict. Else the attempt fails with the extra paths.                                                                                                                        |

Git access for the agent's push: the agent process gets git config in its environment
(`GIT_CONFIG_COUNT`) that names a credential helper for the forge URL only: `agent-os
git-credential`. The helper asks the daemon (`task.gitCredential`), which answers only while this
device holds the claim of the task, and only for the host of the project's forge. The token is not
in the URL, the environment, the prompt or the logs. The forge's branch protection on `main` stops
a push there.

## Services

| Service             | Feature     | What it does                                                                                                          |
| ------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------- |
| `Scheduler`         | `execution` | `wake`, `pause`, `resume`, `status`, `claimAndStartReadyTasks`. Live: `SchedulerLive`, a thin wrapper of the machines |
| `TaskRunner`        | `execution` | `run(project, task)` gives an `AttemptOutcome`. It applies no final change: the attempt machine does                  |
| `Workspaces`        | `execution` | `prepare(project, task)` gives a worktree on `agent-os/<task>` and the credential env; `remove`                       |
| `RunLog`            | `agent`     | `write`, `follow`, `attempts`, `prune`. Live: `RunLogFile`                                                            |
| `Settings`          | `settings`  | `get`, `set` of typed keys (`DeviceSettings`, a Schema per key). Live: `SettingsSqlite`                               |
| `Git`               | `git`       | `fetch`, `addWorktree`, `removeWorktree`, `diffNames`, `log`, `remoteHead`, `mergeBase`                               |
| `ProjectStateStore` | `state`     | `readyTasks` (R1 to R5), `claim`, `heartbeat`, `expireStale`, `task.started`, `task.footprint.grown`                  |
| `AgentRuntime`      | `agent`     | `workspace-write` access in the worktree, an `outputSchema` for the final answer, extra env for the process           |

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

## State machines

The scheduler is two state machines of the `effect-machine` library, in
`packages/daemon/src/execution/live/SchedulerMachines.ts`. The project run machine is the parent:
each project has one. It starts an attempt machine as a child for each task it claims.
`SchedulerLive` only starts the parent of each project and sends it `Wake`, `Pause` and `Resume`.

```mermaid
stateDiagram-v2
  direction LR
  state "Project run machine (parent)" as Project {
    [*] --> StartingReadyTasks
    StartingReadyTasks --> WaitingForWork: ReadyTasksStarted
    StartingReadyTasks --> StartingReadyTasks: Wake, AttemptEnded (start now)
    WaitingForWork --> StartingReadyTasks: Wake, IntervalElapsed, AttemptEnded (start now)
    StartingReadyTasks --> Paused: Pause, DeviceProblem
    WaitingForWork --> Paused: Pause, DeviceProblem
    Paused --> StartingReadyTasks: Resume
  }
  state "Attempt machine (child)" as Attempt {
    [*] --> Running
    Running --> Ended: TurnFinished
    Running --> RetryLater: AgentFailed (attempt below 3)
    Running --> GaveUp: AgentFailed (attempt 3)
    Running --> DeviceProblem: DeviceFailed
    Running --> Stopped: Stop
    Running --> ClaimLost: ClaimLost
  }
```

Project run machine:

- In `StartingReadyTasks` it runs `claimAndStartReadyTasks`: `expireStale`, then `readyTasks` and
  `claim` while fewer than `execution.parallel` attempts run on this device, and an attempt machine
  for each claim. These rounds run one at a time over all projects. A wake in this state re-enters
  it: the round in progress ends, then one more starts, so no wake is lost.
- In `WaitingForWork` a timer sends `IntervalElapsed` after 30 s.
- `Pause` (the user) stops the children. `DeviceProblem` (from a child) pauses with no stop: the
  other attempts run on. In `Paused` it claims nothing until `Resume`.

Attempt machine: in `Running` it runs `TaskRunner.run`. Each end applies its change and tells the
parent `AttemptEnded`. After an error the parent waits for the interval, so a retry is not at once.

| End             | Change                                            | Starts ready tasks now |
| --------------- | ------------------------------------------------- | ---------------------- |
| `Ended`         | The final change of the outcome (below)           | yes                    |
| `Stopped`       | `task.released` (note `stopped`)                  | yes                    |
| `ClaimLost`     | none (another device or `expireStale` took it)    | yes                    |
| `RetryLater`    | `task.released` (note: the error)                 | no                     |
| `GaveUp`        | `task.failed` (note: `attempt 3: ` and the error) | no                     |
| `DeviceProblem` | `DeviceProblem` to the parent, `task.released`    | no                     |

A daemon stop stops every attempt first and waits, so their tasks are released.

## One attempt

```mermaid
sequenceDiagram
  participant AM as Attempt machine
  participant T as TaskRunner
  participant W as Workspaces
  participant G as Git
  participant A as AgentRuntime
  participant L as RunLog
  participant S as ProjectStateStore
  AM->>T: run(project, task)
  T->>W: prepare(project, task)
  W->>G: fetch; addWorktree agent-os/<task> (user's clone)
  T->>A: open(launch, worktree, workspace-write, credential env)
  T->>S: apply task.started {task, attempt}
  par heartbeat
    T->>S: heartbeat(task) (lost lease: ClaimLost)
  and agent turn
    T->>A: prompt(task spec and criteria, outputSchema RunOutcome)
    A-->>L: write(task, attempt, update) per AgentUpdate
    A->>G: the agent commits and pushes agent-os/<task>
  end
  T->>G: fetch base branch, mergeBase, diffNames, log, remoteHead
  T->>T: checks: clean tree, pushed, commit messages, diff check
  T->>W: remove(worktree)
  T-->>AM: AttemptOutcome
  AM->>S: apply task.verified | task.done | task.failed
```

### Outcomes

| Case                                                    | Change                                | Notes                                    |
| ------------------------------------------------------- | ------------------------------------- | ---------------------------------------- |
| `changed`, all criteria met, diff check passes, pushed  | `task.verified` (with the PR text)    | Branch `agent-os/<task>` in the forge    |
| `no-change`, all criteria met, empty diff               | `task.done` (no PR)                   |                                          |
| `failed`, or a criterion not met                        | `task.failed` (note: the criteria)    | The requirement goes `failed`            |
| Diff writes a path that conflicts with a task in flight | `task.failed` (note: the paths)       | D11                                      |
| Diff writes extra paths with no conflict                | `task.footprint.grown`, then as above | D11                                      |
| Not pushed, dirty tree, or a bad commit message         | `task.failed` (note: what failed)     | D4                                       |
| Agent start or protocol error                           | `task.released`                       | `task.failed` at attempt 3 (D7)          |
| No agent, sign-in needed, git, forge or disk error      | `task.released`, the project pauses   | `scheduler status` shows the reason (D7) |

### Diff check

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

| Error                        | Effect                                     | Found by                                                                                               |
| ---------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `writes` too large           | less parallel                              | V7 limits folders; a lint warns                                                                        |
| `writes` too small           | unsafe parallel                            | diff check: grow the footprint when there is no conflict; else the task fails                          |
| missing `needs`              | the agent may write its own copy or a stub | diff check: a new file for a contract that another task provides fails                                 |
| wrong contract name          | V2 fails                                   | `InvalidPlan` with close names; the agent tries again                                                  |
| `provides` that nobody needs | wrong name later                           | warning; `tasks` shows it                                                                              |
| missing `alters`             | broken `main` after both merge             | rebase and checks on `main` before each merge ([plans/review-and-merge.md](plans/review-and-merge.md)) |

## Later in this area

- Start dependents before `done` (stacked branches on a mergeable provider PR) if waiting for merges is too slow.
- A lint from git history: warn when two parallel tasks write files that often change together.
- A hold in `in_review` has no time limit. Show a warning after an age limit.
- Contracts are the stable identity across a re-plan. A split gives the parent's facts to the children. A new provider takes over the contracts of a failed task.
- A setting to keep a project paused after a daemon restart.
