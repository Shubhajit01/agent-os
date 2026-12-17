# Slice 6: plan and run tasks

Status: 6a interfaces in review (2026-12-17). No live Layers yet. The owner decisions below are the recommended answers until the owner confirms them.

Goal: a `locked` requirement becomes a task DAG (slice 6a), and the daemon runs the ready tasks
with an agent (slice 6b). The `Reconciler` (PRs, merges) stays in slice 7.

## Split

Slice 6 is too large for one plan. Two parts, each with its own plan, interfaces PR and Layer PRs:

| Part   | What the user gets                                       | Services                                   |
| ------ | -------------------------------------------------------- | ------------------------------------------ |
| **6a** | `req plan <id>`: an agent makes a task DAG; `tasks` list | `Planner`, `Planning` (new use case)       |
| 6b     | The daemon runs ready tasks; `logs <task>`               | `Scheduler`, `TaskRunner`, `RunLog`, `Git` |

6b starts after the 6a interfaces PR merges (it reads the tasks that 6a writes). This document
gives 6a in full and 6b as an outline.

### 6a PRs (each on its own branch from `main`)

| #   | PR                                                                                                           | Depends on |
| --- | ------------------------------------------------------------------------------------------------------------ | ---------- |
| 1   | Interfaces: domain schemas and errors, `Planner`, `Planning`, `PlanningRpcs` (not served), Store check, docs | none       |
| 2   | `PlannerAgent`: the live `Planner` (prompt, decode, DAG checks), fake `AgentRuntime`                         | 1          |
| 3   | `PlanningLive`: the use case, fake `Planner`                                                                 | 1          |
| 4   | Handlers, serve `PlanningRpcs`, `DaemonClient` calls, e2e test                                               | 2, 3       |
| 5   | CLI: `req plan <id>`, `tasks`                                                                                | 4          |

PRs 2 and 3 can go in parallel.

## 6a: what the user does

| Command                  | RPC                | What happens                                                                                                                                                      |
| ------------------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent-os req plan <id>` | `requirement.plan` | An agent reads the repo and the locked requirement, and makes a DAG. The tasks are stored (status `planned`); the requirement becomes `planned`. Prints the tasks |
| `agent-os tasks`         | `task.list`        | Tasks of the project: id, status, title, requirement, depends on                                                                                                  |
| `agent-os req show <id>` | `requirement.get`  | As today (progress already counts tasks)                                                                                                                          |

## 6a flow

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as CLI or GUI
  participant D as Daemon RPC
  participant P as Planning
  participant PL as Planner
  participant A as Agents
  participant R as AgentRuntime
  participant S as ProjectStateStore
  participant I as IdGenerator
  U->>CLI: req plan req_...
  CLI->>D: requirement.plan project, requirement
  D->>P: Planning.plan
  P->>S: requirement: locked? else RequirementNotLocked
  P->>A: Agents.default, else AgentNotFound
  P->>PL: Planner.plan launch, repo, requirement text + structured form
  PL->>R: open cwd = repo, access read-only
  PL->>R: prompt: instructions + requirement, outputSchema = PlanDraft
  R-->>PL: TurnEnded.result JSON
  PL->>PL: decode PlanDraft, check keys, deps, no cycle, 1..30 tasks, else InvalidPlan
  PL-->>P: PlanDraft (local keys, no IDs)
  P->>I: make tsk id per key
  P->>S: transaction: task.planned per task, task.edge.added per dependency
  Note over S: requirement status becomes planned
  P-->>D: tasks
  D-->>CLI: Array of Task
  CLI-->>U: the task DAG
```

```mermaid
flowchart TD
  L[locked] -- req plan --> PL{agent plan valid?}
  PL -- yes --> P[planned: tasks stored]
  PL -- no: InvalidPlan or agent error --> L
  D[draft] -- req plan --> E[RequirementNotLocked]
  P -- req plan again --> E2[RequirementNotLocked: re-plan is slice 8]
  P -- slice 6b runs tasks --> X[done or failed]
```

Nothing is stored when the agent fails or the plan is not valid: the user runs `req plan` again.

One plan per requirement at a time (owner, 2026-12-17). `Planning` holds an in-memory lock from
the `locked` check to the store; a second `req plan` fails at once with `PlanInProgress` (no agent
turn spent). The lock ends on success, on any error and on interruption; on a crash it goes with
the process. SQLite is not needed: one daemon per device (`Lifecycle`). As a safety net the
transaction checks `locked` again before it writes. Phase 2 (more devices) needs a lock in the
shared state.

## 6a interface changes

Schema is the single source of truth; every TS type comes from a Schema.

### Domain

| Item                   | Change                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------- |
| `PlanDraftTask`        | New: `key` (local, such as `t1`), `title`, `instructions`, `acceptanceCriteria`, `dependsOn` (keys) |
| `PlanDraft`            | New: `{ tasks: PlanDraftTask[] }`. The `outputSchema` of the planning turn                          |
| `RequirementNotLocked` | New error: `{ requirement, status }`. Only a `locked` requirement is planned                        |
| `InvalidPlan`          | New error: `{ reason }`. Duplicate key, unknown dependency, cycle, no tasks, too many tasks         |
| `Task.parent`          | Stays in the schema; 6a does not set it (flat DAG, decision 3)                                      |

### Store (`ProjectStateStore`)

`apply task.planned` refuses a requirement that is not `locked` or `planned` (`InvalidChange`).
No migration: the tables are there since slice 3.

### Services

| Service    | Kind                       | Interface                                                                                               |
| ---------- | -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `Planner`  | domain service (via agent) | `plan({ launch, repo, requirement }) -> PlanDraft`. Writes nothing. Errors: `InvalidPlan`, agent errors |
| `Planning` | use case                   | `plan(project, requirement) -> Task[]`, `tasks(project) -> Task[]`                                      |

`Planner` replaces the old draft interface (`context.finished`, `parent` keys removed).

### Protocol: new group `PlanningRpcs`

| RPC                | Payload                  | Success       |
| ------------------ | ------------------------ | ------------- |
| `requirement.plan` | `project`, `requirement` | `Array<Task>` |
| `task.list`        | `project`                | `Array<Task>` |

`task.list` moves from `TaskRpcs` to `PlanningRpcs`. `TaskRpcs` keeps `task.logs` for 6b.

## 6a decisions for the owner

| #   | Question                                    | Recommended                                                                                      |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | When is a requirement planned?              | The user runs `req plan <id>`. No automatic plan on lock. Simple, and the user controls the cost |
| 2   | What does the planning agent get?           | The requirement text and the structured form, and read-only access to the repo. Not the chat     |
| 3   | Flat DAG or parent tasks?                   | Flat: tasks and dependencies only. `parent` stays unused                                         |
| 4   | Limit on tasks per plan                     | 1 to 30. More is `InvalidPlan`                                                                   |
| 5   | Plan again (`req plan` on a `planned` one)? | Refused (`RequirementNotLocked`). A change is a new requirement; clean-up is slice 8             |
| 6   | Show the plan before it is stored?          | No. Stored at once; tasks run only when 6b exists. A review step can come with the GUI           |

## 6b outline (own plan later)

- `Scheduler`: a loop per project, started by the daemon. Reads `readyTasks`, `claim`s, gives each
  task to the `TaskRunner`. A limit of parallel attempts per device.
- `TaskRunner`: a git worktree for branch `agent-os/<task>` under `~/.agent-os/` (Agent OS writes
  nothing in the user's clone), an agent session with write access in the worktree, heartbeat,
  then commit and push; applies `task.verified`, `task.done` (no change) or `task.failed`.
- `RunLog`: agent updates per attempt in `~/.agent-os/runs/<project>/`; `task.logs` streams them.
- `Git`: worktree, commit, push of a branch.
- Open for the 6b plan: who commits (agent or runner), how acceptance criteria are checked, the
  parallel limit, the lease time, and a start and stop command for runs.
