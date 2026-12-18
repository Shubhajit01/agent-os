# Task execution (slice 6b)

The daemon runs the ready tasks of a planned requirement with an agent. Today `req plan` stores
tasks in status `planned` ([planning.md](../planning.md)), and nothing runs them. The services
`Scheduler`, `TaskRunner` and `RunLog` exist as interfaces only. `task.logs` is in the protocol and
is not served.

## What the user gets

| Command                | RPC         | What happens                                     |
| ---------------------- | ----------- | ------------------------------------------------ |
| `agent-os tasks`       | `task.list` | Today. Shows the status and attempt of each task |
| `agent-os logs <task>` | `task.logs` | A stream of the agent's output for the task      |

## Services

- `Scheduler`: a loop per project, started by the daemon. It reads `readyTasks`, calls `claim`, and gives each task to the `TaskRunner`. A limit sets the parallel attempts per device.
- `TaskRunner`: a git worktree for branch `agent-os/<task>` under `~/.agent-os/` (Agent OS writes nothing in the user's clone). An agent session with `workspace-write` access in the worktree. A heartbeat. Then commit and push. It applies `task.verified`, `task.done` (no change) or `task.failed`.
- `RunLog`: agent updates per attempt in `~/.agent-os/runs/<project>/`. `task.logs` streams them.
- `Git`: worktree, commit and push of a branch.

Open points for the build: who commits (agent or runner), how acceptance criteria are checked, the
parallel limit, the lease time, and a start and stop command for runs.

## Claim and run

```mermaid
sequenceDiagram
  participant SC as Scheduler
  participant S as ProjectStateStore
  participant T as TaskRunner
  participant G as Git
  SC->>S: readyTasks(project)
  SC->>S: claim(task, ttl) -> Task (attempts + 1)
  T->>G: worktree on agent-os/<task>, agent runs, push
  T->>S: apply(task.verified)
```

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  participant BG as Scheduler loop
  BG->>S: ProjectStateStore.readyTasks
  BG->>S: ProjectStateStore.claim (task.claimed, attempts + 1)
  BG->>S: TaskRunner.run on agent-os/<task>: Git.addWorktree, AgentRuntime.open
  BG->>S: RunLog.write per agent update
  U->>CLI: agent-os logs tsk_...
  CLI->>D: task.logs project, task
  D->>S: RunLog.follow task, attempt
  D-->>CLI: stream of RunLogLine
  BG->>S: ProjectStateStore.apply task.verified
```

## Ready rule

`t` is ready iff:

- R1 `t` is `planned`.
- R2 each dependency `s → t` is met.
- R3 no open discussion names `t`.
- R4 no task in flight (claimed to `in_review`) has a conflict (`⟂`) with `t`.
- R5 no older ready task has a conflict with `t`. Age order stops a task with a large footprint from starving.

R4 needs no test of `≤` in SQL: R2 makes every ancestor done. There is no deadlock: a task in flight
waits for nothing in the graph. `claim` uses `BEGIN IMMEDIATE` and checks R4 again. Path overlap in
SQL uses `substr(q, 1, length(p)) = p`, not `LIKE` (`_` and `%` are wildcards).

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
- PRs come only with the `Reconciler` ([review-and-merge.md](review-and-merge.md)). Until then, a dependency is met when `s` is `done`.

## What the agent can get wrong

| Error                        | Effect                                     | Found by                                                                                |
| ---------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------- |
| `writes` too large           | less parallel                              | V7 limits folders; a lint warns                                                         |
| `writes` too small           | unsafe parallel                            | diff check: if the extra path has no conflict, the footprint grows; else the task stops |
| missing `needs`              | the agent may write its own copy or a stub | diff check: a diff that adds a contract that another task provides fails                |
| wrong contract name          | V2 fails                                   | `InvalidPlan` with close names; the agent tries again                                   |
| `provides` that nobody needs | wrong name later                           | warning; `tasks` shows it                                                               |
| missing `alters`             | broken `main` after both merge             | rebase and checks on `main` before each merge                                           |

Append files give no conflict. The runner rebases on `main` and runs the checks again before the PR.

## Later in this area

- Footprint growth (like the growing phase of two-phase locking): a run may add paths that have no conflict. Only a real overlap stops it.
- A lint from git history: warn when two parallel tasks write files that often change together.
- A hold in `in_review` has no time limit. Show a warning after an age limit.
- Contracts are the stable identity across a re-plan. A split gives the parent's facts to the children. A new provider takes over the contracts of a failed task. Parent tasks, if added, are views (the union of the children's facts), not scheduled nodes.
