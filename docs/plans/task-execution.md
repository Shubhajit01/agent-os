# Task execution (slice 6b)

The daemon runs the ready tasks of a planned requirement with an agent. Today `req plan` stores
tasks in status `planned` ([planning.md](../planning.md)), and nothing runs them. The services
`Scheduler`, `TaskRunner` and `RunLog` exist as interfaces only. `task.logs` is in the protocol and
is not served.

PRs and merges come later ([review-and-merge.md](review-and-merge.md)). This plan ends at a pushed
branch per task in the local forge, with status `verified`.

## What the user gets

| Command                    | RPC          | What happens                                                  |
| -------------------------- | ------------ | ------------------------------------------------------------- |
| `agent-os run`             | `run.start`  | Starts the scheduler for the project of the current folder    |
| `agent-os run stop`        | `run.stop`   | Stops new claims; attempts in flight end and are released     |
| `agent-os run status`      | `run.status` | Running or not, the limit, and the attempts in flight         |
| `agent-os tasks`           | `task.list`  | Today. Adds the attempt number and the last note              |
| `agent-os logs <task>`     | `task.logs`  | Past lines of the last attempt, then live lines until it ends |
| `agent-os logs <task> -a2` | `task.logs`  | The same for attempt 2                                        |

## Decisions

Each line has a recommended answer. The owner confirms or changes them before the interfaces PR.

| #   | Question                             | Recommended                                                                                                                                                                                | Other options                                                    |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| D1  | How do runs start?                   | Explicit `agent-os run` per project, and `run stop`. The scheduler state is in memory. After a daemon restart, runs do not start again.                                                    | Start at once after `req plan`; keep "running" in the Core state |
| D2  | Where does the agent work?           | A clone from the local forge in `~/.agent-os/work/<project>/`, and one git worktree per task. The user's clone is not touched.                                                             | Worktrees of the user's clone (`.git` changes there)             |
| D3  | When is a dependency met in 6b?      | When the provider is `verified` (its branch is pushed). The dependent task starts from the provider's branch (stacked). M1 to M6 replace this when the `Reconciler` exists.                | Wait for `done` (all chains stop until slice 7)                  |
| D4  | Who commits?                         | The runner, after the agent's last turn. One commit per attempt, with message `<type>: <task title>`. The agent has no git push access.                                                    | The agent commits                                                |
| D5  | How are acceptance criteria checked? | The agent's final answer has a schema: `outcome` (`changed`, `no-change`, `failed`) and one line per criterion (`met`, `evidence`). Then a diff check against `writes` (below).            | A second agent turn that only reviews                            |
| D6  | Parallel limit and lease             | 2 attempts per device. Lease 5 min, heartbeat each 1 min.                                                                                                                                  | A limit per project; a config file                               |
| D7  | Retries                              | Agent start or protocol error, or lost lease: `task.released`, and the task is ready again. After 3 attempts: `task.failed`. Criteria not met or `outcome: failed`: `task.failed` at once. | Retry all failures                                               |
| D8  | Where are run logs?                  | JSONL files `~/.agent-os/runs/<project>/<task>/<attempt>.jsonl`. Deleted after 14 days.                                                                                                    | Rows in SQLite                                                   |
| D9  | Where do R4 and R5 run?              | In TypeScript with `TaskGraph.conflictOf`. The Store returns R1 to R3 candidates and the tasks in flight. `claim` checks R4 again in its transaction.                                      | In SQL                                                           |
| D10 | `claimed` to `running`               | A new change `task.started {task, attempt}` when the agent session opens.                                                                                                                  | The runner sets `running` with `task.claimed`                    |
| D11 | Footprint growth                     | A new change `task.footprint.grown {task, paths}` when the diff writes outside `writes` and no task in flight has a conflict. Else the attempt fails with the extra paths.                 | Always fail on an extra path                                     |

## Services

| Service             | Feature     | Status today   | Change                                                                                          |
| ------------------- | ----------- | -------------- | ----------------------------------------------------------------------------------------------- |
| `Scheduler`         | `execution` | interface      | `start`, `stop`, `status`, `tick`. A fiber per project. Limit per device (D6)                   |
| `TaskRunner`        | `execution` | interface      | `run(project, task)` returns `AttemptOutcome`. It applies no final change; the `Scheduler` does |
| `Workspaces`        | `execution` | new            | `prepare(project, task, bases)` returns a worktree path on `agent-os/<task>`. `remove(path)`    |
| `RunLog`            | `agent`     | interface      | `write`, `follow`, `attempts(task)`, `prune(age)`                                               |
| `Git`               | `git`       | live (partial) | Adds `clone`, `fetch`, `addWorktree`, `removeWorktree`, `merge`, `commitAll`, `diffNames`       |
| `ProjectStateStore` | `state`     | live           | `readyTasks` gives R1 to R5 (D9). `claim` checks R4. `task.started`, `task.footprint.grown`     |
| `AgentRuntime`      | `agent`     | live           | No change. `workspace-write` access in the worktree, `outputSchema` for the final answer        |

`RunOutcome` (domain, a Schema): `outcome`, `summary`, `criteria: [{text, met, evidence}]`. The
agent's final answer is decoded with it, as in `agentJsonTurn`.

## Ready rule

`t` is ready iff:

- R1 `t` is `planned`.
- R2 each dependency `s → t` is met.
- R3 no open discussion names `t`.
- R4 no task in flight (claimed to `in_review`) has a conflict (`⟂`) with `t`.
- R5 no older ready task has a conflict with `t`. Age order stops a task with a large footprint from starving.

R4 skips the ancestors of `t`: their dependency is met (R2), and `t` builds on their branch (D3), so
an overlap with an ancestor is not a conflict. There is no deadlock: a task in flight waits for
nothing in the graph. `claim` uses `BEGIN IMMEDIATE` and checks R4 again (D9).

### A dependency is met when the provider is mergeable

A dependency `s → t` is met when `s` is `done`, or when all of these hold for the PR of `s`:

| #   | Condition                                                                              | Source              | Status   |
| --- | -------------------------------------------------------------------------------------- | ------------------- | -------- |
| M1  | The PR is open, and its head is the latest commit of branch `agent-os/<s>`             | forge API           | proposed |
| M2  | No merge conflict with its base branch (Gitea `mergeable: true`)                       | forge API           | decided  |
| M3  | CI green: all required checks on the head commit are `success`; none pending or failed | forge commit status | decided  |
| M4  | The task's own checks passed (acceptance criteria): task status `verified` or later    | store               | proposed |
| M5  | No review asks for changes                                                             | forge reviews       | proposed |
| M6  | No open discussion names `s`                                                           | store               | proposed |

A human approval is not needed (that would be `done`). Consequences:

- `t` branches from the branch of `s` (a stacked PR). PRs merge in graph order.
- The `Reconciler` checks M1 to M6 and stores one flag on the task. If a condition becomes false later (for example a new conflict), `t` keeps running, but its PR does not merge until `s` is mergeable again. New dependents of `s` do not start.
- The same rule ends the R4 hold.
- PRs come only with the `Reconciler` ([review-and-merge.md](review-and-merge.md)). Until then, a dependency is met when `s` is `verified` (D3).

## Run a project

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant SC as Scheduler
  participant S as ProjectStateStore
  U->>CLI: agent-os run
  CLI->>D: run.start {project}
  D->>SC: start(project)
  SC-->>D: void (fiber forked)
  loop each tick (on start, after an attempt ends, and every 30 s)
    SC->>S: expireStale(project) -> released tasks
    SC->>S: readyTasks(project) (R1 to R5, age order)
    SC->>S: claim(task, lease) while running < limit
    SC->>SC: fork TaskRunner.run(project, task)
  end
  U->>CLI: agent-os run stop
  CLI->>D: run.stop {project}
  D->>SC: stop(project): no new claims, interrupt attempts
  SC->>S: apply task.released (note "stopped")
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
  T->>W: prepare(project, task, provider branches)
  W->>G: fetch; addWorktree agent-os/<task> from main; merge provider branches
  T->>A: open(launch, worktree, workspace-write)
  T->>S: apply task.started {task, attempt}
  par heartbeat every 1 min
    T->>S: heartbeat(task) (lost lease: interrupt)
  and agent turn
    T->>A: prompt(task spec + criteria, outputSchema RunOutcome)
    A-->>L: write(task, attempt, update) per AgentUpdate
  end
  T->>G: diffNames(worktree, base)
  T->>T: diff check against writes, needs, provides
  T->>G: commitAll; push agent-os/<task> (forge auth, not in the URL)
  T-->>SC: AttemptOutcome
  SC->>S: apply task.verified | task.done | task.failed | task.released
  SC->>W: remove(worktree)
```

### Outcomes

| Case                                                    | Change                                | Notes                                         |
| ------------------------------------------------------- | ------------------------------------- | --------------------------------------------- |
| `changed`, all criteria met, diff check passes, pushed  | `task.verified`                       | Branch `agent-os/<task>` in the forge         |
| `no-change`, all criteria met, empty diff               | `task.done` (no PR)                   | Today's `task.done` with no PR                |
| `failed`, or a criterion not met                        | `task.failed` (note: the criteria)    | Requirement goes `failed` (slice 5 rule)      |
| Diff writes a path that conflicts with a task in flight | `task.failed` (note: the paths)       | D11                                           |
| Diff writes extra paths with no conflict                | `task.footprint.grown`, then as above | D11                                           |
| Agent start or protocol error, lost lease, `run stop`   | `task.released`                       | Ready again; `task.failed` after 3 (D7)       |
| `AgentAuthRequired`                                     | `task.released`, scheduler stops      | `run status` shows the reason                 |
| Git error (fetch, merge of providers, push)             | `task.failed` (note: git output)      | A merge conflict of providers is a plan error |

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

| #   | PR                                                                                                                                                                                                                           | Live code |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 1   | Interfaces: `RunOutcome`, `task.started`, `task.footprint.grown`, `Git` and `Workspaces` and `RunLog` methods, `RunRpcs` (`run.start`, `run.stop`, `run.status`), `task.logs` attempt; this plan becomes `docs/execution.md` | no        |
| 2   | Store: `readyTasks` with R4 and R5, `claim` checks R4, the two new changes                                                                                                                                                   | yes       |
| 3   | `GitLive`: clone, fetch, worktree, merge, commit, diff                                                                                                                                                                       | yes       |
| 4   | `RunLogFile`: JSONL write, follow, prune                                                                                                                                                                                     | yes       |
| 5   | `WorkspacesLive`                                                                                                                                                                                                             | yes       |
| 6   | `TaskRunnerLive` with the fake ACP agent (`run` mode)                                                                                                                                                                        | yes       |
| 7   | `SchedulerLive` (TestClock for the lease and the tick)                                                                                                                                                                       | yes       |
| 8   | Handlers, serve `RunRpcs` and `task.logs`, `DaemonClient`, e2e                                                                                                                                                               | yes       |
| 9   | CLI: `run`, `run stop`, `run status`, `logs`, attempts in `tasks`                                                                                                                                                            | yes       |

PRs 2 to 5 do not depend on each other and can be open at the same time.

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

- M1 to M6 (above) replace D3 when the `Reconciler` exists. Then `t` waits for a mergeable PR of `s`, not only for `verified`.
- A lint from git history: warn when two parallel tasks write files that often change together.
- A hold in `in_review` has no time limit. Show a warning after an age limit.
- Contracts are the stable identity across a re-plan. A split gives the parent's facts to the children. A new provider takes over the contracts of a failed task.
- Runs that start again after a daemon restart (D1).
