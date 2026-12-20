# Task execution (slice 6b)

The daemon runs the ready tasks of a planned requirement with an agent. Today `req plan` stores
tasks in status `planned` ([planning.md](../planning.md)), and nothing runs them. The services
`Scheduler`, `TaskRunner` and `RunLog` exist as interfaces only. `task.logs` is in the protocol and
is not served.

The user only gives requirements. After `req plan`, tasks run on their own. This plan ends at a
pushed branch per task in the local forge, with status `verified`. PRs and merges come with the
`Reconciler` ([review-and-merge.md](review-and-merge.md)). A dependent task starts only when its
provider is `done` (merged), so before the `Reconciler` exists only the tasks with no dependency run.

## What the user gets

| Command                              | RPC                | What happens                                                  |
| ------------------------------------ | ------------------ | ------------------------------------------------------------- |
| none                                 |                    | Ready tasks start on their own after `req plan`               |
| `agent-os scheduler status`          | `scheduler.status` | Paused or not, the limit, and the attempts in flight          |
| `agent-os scheduler pause`, `resume` | `scheduler.pause`  | A safety stop: no new claims; attempts in flight are released |
| `agent-os settings set <key> <v>`    | `settings.set`     | Change a setting, such as `execution.parallel`                |
| `agent-os tasks`                     | `task.list`        | Today. Adds the attempt number and the last note              |
| `agent-os logs <task>`               | `task.logs`        | Past lines of the last attempt, then live lines until it ends |
| `agent-os logs <task> -a2`           | `task.logs`        | The same for attempt 2                                        |

## Decisions

| #   | Question                             | Decision                                                                                                                                                                                     |
| --- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | How do runs start?                   | On their own. The daemon starts a scheduler for each project when it starts, and wakes it on each task change (`req plan`, an attempt ends). `run pause` is a safety stop, in memory.        |
| D2  | Where does the agent work?           | A git worktree of the user's clone, one per task, in `~/.agent-os/work/<project>/<task>/` on branch `agent-os/<task>`. No second clone.                                                      |
| D3  | When is a dependency met?            | When the provider is `done` (its PR merged). The dependent task starts from `main`. No stacked branches.                                                                                     |
| D4  | Who commits?                         | The agent commits and pushes, with Conventional Commits messages. The runner checks the result: clean tree, the branch on the forge is the worktree `HEAD`, commit messages pass commitlint. |
| D5  | How are acceptance criteria checked? | The agent's final answer has a schema: `outcome` (`changed`, `no-change`, `failed`) and one line per criterion (`met`, `evidence`). Then a diff check against `writes` (below).              |
| D6  | Parallel limit and lease             | Settings with defaults: `execution.parallel` 2 per device (minimum 1), `execution.lease` 5 min, `execution.heartbeat` 1 min. The user changes them with `agent-os settings set`.             |
| D7  | Retries                              | Agent start or protocol error, or lost lease: `task.released`, and the task is ready again. After 3 attempts: `task.failed`. Criteria not met or `outcome: failed`: `task.failed` at once.   |
| D8  | Where are run logs?                  | JSONL files `~/.agent-os/runs/<project>/<task>/<attempt>.jsonl`. Deleted after 14 days.                                                                                                      |
| D9  | Where do R4 and R5 run?              | In TypeScript with `TaskGraph.conflictOf`. The Store returns R1 to R3 candidates and the tasks in flight. `claim` checks R4 again in its transaction.                                        |
| D10 | `claimed` to `running`               | A new change `task.started {task, attempt}` when the agent session opens.                                                                                                                    |
| D11 | Footprint growth                     | A new change `task.footprint.grown {task, paths}` when the diff writes outside `writes` and no task in flight has a conflict. Else the attempt fails with the extra paths.                   |

Git auth for the agent's push: the agent process gets git config in its environment
(`GIT_CONFIG_COUNT`) that names a credential helper, `agent-os git-credential`. The helper asks the
daemon (`task.gitCredential`), which answers only while this device holds the claim of the task.
The token is not in the URL, the environment, the prompt or the logs, but the agent can ask the
helper for it while it runs. The forge's branch protection on `main` stops a push there.

## Services

| Service             | Feature     | Status today   | Change                                                                                                            |
| ------------------- | ----------- | -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `Scheduler`         | `execution` | interface      | `wake`, `pause`, `resume`, `status`, `claimAndStartReadyTasks`. A fiber per project, started with the daemon (D1) |
| `TaskRunner`        | `execution` | interface      | `run(project, task)` returns `AttemptOutcome`. It applies no final change; the `Scheduler` does                   |
| `Workspaces`        | `execution` | new            | `prepare(project, task)` returns a worktree path on `agent-os/<task>` from `main`. `remove(path)`                 |
| `RunLog`            | `agent`     | interface      | `write`, `follow`, `attempts(task)`, `prune(age)`                                                                 |
| `Settings`          | `settings`  | new            | `get`, `set` of typed keys (a Schema per key, with a minimum). Rows in the Core state                             |
| `Git`               | `git`       | live (partial) | Adds `fetch`, `addWorktree`, `removeWorktree`, `diffNames`, `log`, `remoteHead`                                   |
| `ProjectStateStore` | `state`     | live           | `readyTasks` gives R1 to R5 (D9). `claim` checks R4. `task.started`, `task.footprint.grown`                       |
| `AgentRuntime`      | `agent`     | live           | No change. `workspace-write` access in the worktree, `outputSchema` for the final answer                          |

`RunOutcome` (domain, a Schema): `outcome`, `summary`, `criteria: [{text, met, evidence}]`. The
agent's final answer is decoded with it, as in `agentJsonTurn`.

## Ready rule

`t` is ready iff:

- R1 `t` is `planned`.
- R2 each dependency `s → t` is met.
- R3 no open discussion names `t`.
- R4 no task in flight (claimed to `in_review`) has a conflict (`⟂`) with `t`.
- R5 no older ready task has a conflict with `t`. Age order stops a task with a large footprint from starving.

R4 and R5 in plain words: two tasks that touch the same files (or one changes a contract that the
other uses) never run at the same time. R4 waits for the running one to finish. R5 lets the older
task go first, so a big task is not passed over forever.

R4 needs no test of the graph order: R2 makes every ancestor `done`, so no ancestor is in flight.
There is no deadlock: a task in flight waits for nothing in the graph. `claim` uses
`BEGIN IMMEDIATE` and checks R4 again (D9).

### A dependency is met when the provider is done

A dependency `s → t` is met when `s` is `done`: its PR is merged into `main` (or it had no change).
`t` then starts from `main`. There are no stacked branches.

## Run a project

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant SC as Scheduler
  participant S as ProjectStateStore
  Note over SC: daemon start: one fiber per project
  U->>CLI: agent-os req plan req_...
  CLI->>D: requirement.plan
  D->>S: apply task.planned, task.edge.added
  D->>SC: wake(project)
  loop each wake, and every 30 s
    SC->>S: expireStale(project) -> released tasks
    SC->>S: readyTasks(project) (R1 to R5, age order)
    SC->>S: claim(task, lease) while running < execution.parallel
    SC->>SC: fork TaskRunner.run(project, task)
  end
  U->>CLI: agent-os scheduler pause (optional)
  CLI->>D: scheduler.pause {project}
  D->>SC: pause(project): no new claims, interrupt attempts
  SC->>S: apply task.released (note "paused")
```

## One attempt

```mermaid
sequenceDiagram
  participant SC as Scheduler
  participant T as TaskRunner
  participant W as Workspaces
  participant G as Git
  participant A as AgentRuntime
  participant L as RunLog
  participant S as ProjectStateStore
  SC->>T: run(project, task)
  T->>W: prepare(project, task)
  W->>G: fetch; addWorktree agent-os/<task> from main (user's clone)
  T->>A: open(launch, worktree, workspace-write)
  T->>S: apply task.started {task, attempt}
  par heartbeat every 1 min
    T->>S: heartbeat(task) (lost lease: interrupt)
  and agent turn
    T->>A: prompt(task spec + criteria, outputSchema RunOutcome)
    A-->>L: write(task, attempt, update) per AgentUpdate
    A->>G: agent commits and pushes agent-os/<task>
  end
  T->>G: diffNames(main..HEAD), log, remoteHead
  T->>T: checks: clean tree, pushed, commitlint, diff check
  T-->>SC: AttemptOutcome
  SC->>S: apply task.verified | task.done | task.failed | task.released
  SC->>W: remove(worktree)
```

### Outcomes

| Case                                                    | Change                                | Notes                                    |
| ------------------------------------------------------- | ------------------------------------- | ---------------------------------------- |
| `changed`, all criteria met, diff check passes, pushed  | `task.verified`                       | Branch `agent-os/<task>` in the forge    |
| `no-change`, all criteria met, empty diff               | `task.done` (no PR)                   | Today's `task.done` with no PR           |
| `failed`, or a criterion not met                        | `task.failed` (note: the criteria)    | Requirement goes `failed` (slice 5 rule) |
| Diff writes a path that conflicts with a task in flight | `task.failed` (note: the paths)       | D11                                      |
| Diff writes extra paths with no conflict                | `task.footprint.grown`, then as above | D11                                      |
| Agent start or protocol error, lost lease, `run pause`  | `task.released`                       | Ready again; `task.failed` after 3 (D7)  |
| `AgentAuthRequired`, no agent, any other device error   | `task.released`, scheduler pauses     | `run status` shows the reason; no fail   |
| Not pushed, dirty tree, or a bad commit message         | `task.failed` (note: what failed)     | D4                                       |
| Git error (fetch, worktree), forge down, disk           | `task.released`, scheduler pauses     | A retry fails the same way: no fail      |

### Diff check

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
  D->>L: follow(task, attempt or last)
  L-->>D: past lines, then live lines
  D-->>CLI: stream RunLogLine
  Note over L: the stream ends when the attempt ends
```

## PRs

Each PR is on its own branch from `main`, after the one above it merges.

| #   | PR                                                                                                                                                                                                                                                                                                               | Live code |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 1   | Interfaces: `RunOutcome`, `RunStatus`, `DeviceSettings`, `task.started` and `task.footprint.grown` (with the Store), `Settings`, `Workspaces`, `TaskRunner`, `Scheduler` and `RunLog`, `RunRpcs` (`run.status`, `run.pause`, `run.resume`, `run.gitCredential`, `config.get`, `config.set`), `task.logs` attempt | no        |
| 2   | Store: `readyTasks` with R4 and R5, `claim` checks R4                                                                                                                                                                                                                                                            | yes       |
| 3   | `SettingsLive` (table, migration)                                                                                                                                                                                                                                                                                | yes       |
| 4   | `Git`: fetch, worktree, clean, diff, log, remote head (interface and `GitCli` in one PR: no stubs)                                                                                                                                                                                                               | yes       |
| 5   | `RunLogFile`: JSONL write, follow, prune                                                                                                                                                                                                                                                                         | yes       |
| 6   | `WorkspacesLive` (worktree and credential helper)                                                                                                                                                                                                                                                                | yes       |
| 7   | `TaskRunnerLive` with the fake ACP agent (`run` mode)                                                                                                                                                                                                                                                            | yes       |
| 8   | `SchedulerLive` (TestClock for the lease and the tick), started with the daemon, woken by `req plan`                                                                                                                                                                                                             | yes       |
| 9   | Handlers, serve `RunRpcs`, `config` and `task.logs`, `DaemonClient`, e2e                                                                                                                                                                                                                                         | yes       |
| 10  | CLI: `run status`, `run pause`, `run resume`, `config`, `logs`, attempts in `tasks`                                                                                                                                                                                                                              | yes       |

PRs 2 to 6 do not depend on each other and can be open at the same time. When all are built, this
plan becomes `docs/execution.md`.

## What the agent can get wrong

| Error                        | Effect                                     | Found by                                                                                   |
| ---------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `writes` too large           | less parallel                              | V7 limits folders; a lint warns                                                            |
| `writes` too small           | unsafe parallel                            | diff check: grow the footprint when there is no conflict; else the task fails              |
| missing `needs`              | the agent may write its own copy or a stub | diff check: a new file for a contract that another task provides fails                     |
| wrong contract name          | V2 fails                                   | `InvalidPlan` with close names; the agent tries again                                      |
| `provides` that nobody needs | wrong name later                           | warning; `tasks` shows it                                                                  |
| missing `alters`             | broken `main` after both merge             | rebase and checks on `main` before each merge ([review-and-merge.md](review-and-merge.md)) |

## Later in this area

- Start dependents before `done` (stacked branches on a mergeable provider PR) if waiting for merges is too slow.
- A lint from git history: warn when two parallel tasks write files that often change together.
- A hold in `in_review` has no time limit. Show a warning after an age limit.
- Contracts are the stable identity across a re-plan. A split gives the parent's facts to the children. A new provider takes over the contracts of a failed task.
- A setting to keep a project paused after a daemon restart.
