# Planning

A `locked` requirement becomes a task graph (a DAG). An agent reads the repo and the requirement
and gives **facts** about each task. Code derives the edges from the facts, with rules that tests
check. The tasks then run on their own: see [execution.md](execution.md).

## What the user does

| Command                  | RPC                            | What happens                                                                                                                |
| ------------------------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `agent-os req plan <id>` | `requirement.plan`             | An agent makes a plan. The tasks are stored (status `planned`); the requirement becomes `planned`. The CLI prints the tasks |
| GUI: the state of a plan | `requirement.planningProgress` | The last plan of each requirement: the agent plans, the tasks are there, or why it failed                                   |
| `agent-os tasks`         | `task.list`                    | Tasks of the project: number, status, title, requirement, depends on. `task.list` sends no instructions (`TaskInList`)      |
| `agent-os req show <id>` | `requirement.get`              | Progress counts the tasks                                                                                                   |
| GUI: "Approve plan"      | `requirement.approvePlan`      | Careful only: the requirement waits for this before its tasks can start. Then it is `planned`                               |

`req plan` works on a `locked` requirement only. A `draft` or an already `planned` requirement gives
`RequirementNotLocked`. The daemon plans nothing on lock; the GUI's "Lock and plan" calls both. The agent gets the requirement
text, the structured form and open work, with read-only access to the repo. It does not get the chat.

At the `Careful` level ([permissions.md](permissions.md)) the plan's transaction also applies
`requirement.plan.approval.asked`: the requirement is `waiting_for_approval`, and none of its tasks
is ready. `requirement.approvePlan` applies `requirement.plan.approved` (else
`PlanNotWaitingForApproval`), and the scheduler wakes. To turn a plan down, cancel or change the
requirement (`waiting_for_approval` is a status they accept).

### How a plan goes

The daemon knows the last plan of each requirement (`PlanningProgress`), so a screen that opens late
shows the same as one that was open. It sends each change with `daemon.watch`
(`PlanningProgressChanged`). It is in memory only: after a restart no plan runs, and the user plans a
requirement that is still `locked` again.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> AgentPlans: requirement.plan
  AgentPlans --> TasksPlanned: tasks stored
  AgentPlans --> PlanningFailed: InvalidPlan, agent error
  AgentPlans --> PlanningStopped: requirement cancelled
  PlanningFailed --> AgentPlans: requirement.plan
```

A cancelled or replaced requirement stops the agent's turn at once. A turn longer than
`LONGEST_PLANNING_TURN` (30 minutes) fails, so an agent that hangs does not block the project.

A plan goes on in the daemon when its caller leaves (the user closes the tab, or stops the CLI), and
its tasks start.

### Small work: no planning agent

The chat agent has read the code already. When the whole requirement is one small change, it adds
`smallWork` to the structured form: a task title and the files to change. `onlyTaskOfSmallWork`
(domain, `Plan.ts`) then makes the one task from the form, and no planning session runs:

| Task fact                             | From                                                   |
| ------------------------------------- | ------------------------------------------------------ |
| `title`, `writes`                     | `smallWork.taskTitle`, `smallWork.files`               |
| `instructions`                        | goal, constraints, out of scope, the user's first text |
| `acceptanceCriteria`                  | the form                                               |
| `provides`, `needs`, `uses`, `alters` | empty: small work changes no interface that others use |
| `complexity`                          | absent (`usual`): nobody wrote clear steps for `light` |

The planning agent still plans the requirement when one of these is true:

- The form has no `smallWork`, no title or no acceptance criteria.
- The files are not 1 to 3 valid file paths (a folder is not a file).
- The requirement replaces an older one: what is still to do depends on the older tasks.
- An unfinished task of the project provides or alters a contract. The chat agent does not know the
  open work, so it cannot say that this work needs it.

The rest is the same: the graph rules, the approval at Careful, the status. `smallWork` is part of the
form, so each new form replaces it, and the lock fixes it. If the attempt
changes another file, its footprint grows, as in any task (D11 in [execution.md](execution.md)).

## Flow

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
  D->>P: Planning.planRequirement
  P->>P: lock the project, else PlanInProgress
  P->>S: requirement: locked? else RequirementNotLocked
  P->>S: open work: unfinished tasks, locked requirements not planned
  opt not small work (onlyTaskOfSmallWork gives no task)
  P->>A: Agents.default, else AgentNotFound
  P->>PL: Planner.askAgentForTasks launch, repo, requirement, open work
  PL->>R: open cwd = repo, access read-only
  PL->>R: prompt: instructions + requirement + open contracts, outputSchema = PlanDraft
  R-->>PL: TurnEnded.result JSON
  PL->>PL: decode PlanDraft (facts per task), TaskGraph.deriveDependenciesAndConflicts: V1 to V7
  opt not a plan, or it breaks a rule: once
    PL->>R: prompt: the problem, same session
    R-->>PL: TurnEnded.result JSON, checked again, else AgentProtocolError or InvalidPlan
  end
  PL-->>P: PlanDraft (local keys, no IDs)
  end
  P->>I: make tsk id per key
  P->>S: transaction: locked again, TaskGraph.deriveDependenciesAndConflicts again (V1), task.planned per task, task.edge.added per derived edge
  P-->>D: tasks
  CLI-->>U: the task DAG
```

```mermaid
flowchart TD
  L[locked] -- req plan --> SW{small work in the form?}
  SW -- yes: one task, no agent --> P
  SW -- no --> PL{agent plan valid, at most one repair?}
  PL -- yes --> P[planned: tasks stored]
  PL -- no: InvalidPlan or agent error --> L
  D[draft] -- req plan --> E[RequirementNotLocked]
  P -- req plan again --> E2[RequirementNotLocked]
```

Nothing is stored when the agent fails or the plan is not valid. The user runs `req plan` again.
The plan is flat: tasks and derived dependencies, no parent tasks (`Task.parent` is unused). A plan
has 1 to 30 tasks. The plan is stored at once, with no review step.

**One plan per project at a time.** A plan reads the project's open work, so two plans at once could
give two providers of one contract. `Planning` holds an in-memory lock from the `locked` check to
the store. A second `req plan` fails at once with `PlanInProgress`, with no agent turn spent. The
lock ends on success, on any error and when the daemon stops. On a crash it goes with the process. One
daemon runs per device (`Lifecycle`), so SQLite needs no lock. As a safety net, the transaction
checks `locked` and `TaskGraph.deriveDependenciesAndConflicts` (V1) again before it writes.

## Services

| Service    | Kind                       | Interface                                                                                                                                                                 |
| ---------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Planner`  | domain service (via agent) | `plan({ launch, repo, requirement, openWork }) -> PlanDraft`. Writes nothing. Errors: `InvalidPlan`, agent errors                                                         |
| `Planning` | use case                   | `plan(project, requirement) -> Task[]`, `approvePlan(project, requirement) -> Requirement`, `tasks(project) -> Task[]`, `planningProgress(project) -> PlanningProgress[]` |

Live Layers: `PlannerAgent` (the prompt with facts and open work, then `TaskGraph.deriveDependenciesAndConflicts`) and
`PlanningLive`. RPC group `PlanningRpcs`: `requirement.plan`,
`requirement.planningProgress`, `requirement.approvePlan` and `task.list`.

Domain: `PlanDraftTask` (a local `key` such as `t1`, and the `TaskSpec` facts), `PlanDraft`
(`{ tasks }`, the `outputSchema` of the planning turn), `Contract`, `RepoPath`, `TaskGraph`.
Errors: `RequirementNotLocked { requirement, status }`, `InvalidPlan { reason }`, `PlanInProgress`.
`apply task.planned` refuses a requirement that is not `locked` or `planned`.

## Task graph model

### Sets

- `T`: tasks of the project that are not final: this plan, plus unfinished tasks of other requirements.
- `C`: contracts, `kind:name`, such as `rpc:task.watch`, `service:RunLog`, `step:migration-6`. Kinds are a closed list. Names are in normal form (lower-case kind, one separator).
- `P`: repository paths in one canonical form: relative, no `./`, `/`, `//` or `..` at the start or inside. A folder ends with `/`. A new folder can be a footprint. A folder that is already on `main` cannot, unless it is at least 3 levels deep.

### Facts per task (from the agent)

| Fact              | Meaning                                                                | Checked                         |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------- |
| `provides(t) ⊆ C` | new contracts that `t` creates                                         | V1                              |
| `needs(t) ⊆ C`    | new contracts from other tasks that `t` uses                           | V2                              |
| `uses(t) ⊆ C`     | contracts on `main` that `t` uses                                      | not checked; only for conflicts |
| `alters(t) ⊆ C`   | contracts on `main` that `t` changes, renames or deletes               | conflicts                       |
| `writes(t) ⊆ P`   | paths that `t` creates, changes, renames (old and new path) or deletes | conflicts                       |
| `complexity(t)`   | optional: `small`, `usual` or `hard`; chooses the model tier in Auto   | not checked; absent is `usual`  |

The facts are the `TaskSpec` JSON in `tasks.spec`. `history` records them with `task.planned`, and
SQL reads them with `json_each(t.spec, '$.writes')`.

### Validity (else `InvalidPlan`, with near-miss names to fix spelling)

- V1 One provider: each contract has at most one provider in `T` (checked again in the store transaction).
- V2 No open need: each need has a provider in `T`. The error lists close names from `T`.
- V3 No self need: `provides(t) ∩ needs(t) = ∅`.
- V4 Acyclic: the edges below have no cycle (Kahn's algorithm).
- V5 Not empty: `writes(t) ≠ ∅`, or `t` provides a `step:` contract.
- V6 Size: 1 to 30 new tasks.
- V7 Paths are canonical. Facts only name contracts of the closed kinds.
- V8 Provide again: when the plan replaces a requirement, it provides each contract that a failed or discarded task of the requirement (or of an older form it replaced) provided and an open task still needs. That open task gets an edge to the new provider (`edgesFromWaitingTasks`); its edges to the old providers of the contract are removed first.

### Relations (all derived by code)

Let `W(t)` be `writes(t)` without the **append files** (below). `p ⋈ q` iff `p = q`, or `p` is a
folder and `q` starts with `p`, or the reverse.

1. **Dependency (edge)**: `s → t` iff `provides(s) ∩ needs(t) ≠ ∅`. The reason is the contract. Stored as the `edges` row `(from = t, to = s)`: "t waits for s".
2. **Conflict (no edge)**: `s ⟂ t` iff not `s ≤ t`, not `t ≤ s`, and one of:
   - `W(s) ⋈ W(t)` (same files), or
   - `alters(s) ∩ (needs(t) ∪ uses(t) ∪ alters(t)) ≠ ∅`, or the reverse (a contract changes under a user).
3. **Parallel**: `s ∥ t` iff not `s ≤ t`, not `t ≤ s`, and not `s ⟂ t`.

`(T, ≤)` is a partial order. `⟂` is mutual exclusion on top of it.

**Append files** are files where tasks only add lines: barrels (`src/index.ts`), `bun.lock`,
`package.json`, the migrations list. They are a fixed list in code (`APPEND_FILES`). They give no
conflict.

### Pending work

| Pending item                       | What the planner gets     | What code does                                           |
| ---------------------------------- | ------------------------- | -------------------------------------------------------- |
| Unfinished task, other requirement | title and its facts       | `provides` meet needs (cross edge); facts give conflicts |
| Locked requirement, not planned    | title and text, as a hint | nothing; no link                                         |
| Draft requirement                  | nothing                   | nothing                                                  |

Edges across requirements are allowed. A failed provider blocks its dependents the same way inside
one requirement.

### Code

`TaskGraph` (domain) is a pure module: `derive(plan, open) -> { edges, conflicts } | InvalidPlan`,
`overlap`, `reduce`, `waves`. Property tests (fast-check) check: no cycle, each edge has a reason,
reduction keeps the closure, `⟂` is symmetric, and the TS `overlap` equals the SQL test.
`edges` is a cache, written only from `TaskGraph.deriveDependenciesAndConflicts`.

## Example

R1 "Stream task logs" is planned, and `a1` is running. R2 "Watch tasks in the CLI" is the new plan.
`(+ index)` means the task also adds a line to an append file.

| Task                 | Req          | provides         | needs                         | writes                                                                          |
| -------------------- | ------------ | ---------------- | ----------------------------- | ------------------------------------------------------------------------------- |
| a1 RunLog interface  | R1 (running) | service:RunLog   |                               | `packages/daemon/src/runs/` (new folder, + index)                               |
| a2 RunLog file Layer | R1           |                  | service:RunLog                | `packages/daemon/src/runs/live/`                                                |
| a3 `task.logs` RPC   | R1           | rpc:task.logs    | service:RunLog                | `packages/protocol/src/TaskRpcs.ts`, `packages/daemon/src/runs/handlers.ts`     |
| b1 TaskEvent schema  | R2           | schema:TaskEvent |                               | `packages/domain/src/TaskEvent.ts` (+ index)                                    |
| b2 `task.watch` RPC  | R2           | rpc:task.watch   | schema:TaskEvent              | `packages/protocol/src/TaskRpcs.ts`, `packages/daemon/src/planning/handlers.ts` |
| b3 client calls      | R2           | client:watch     | rpc:task.watch, rpc:task.logs | `packages/daemon/src/rpc/DaemonClient.ts`                                       |
| b4 `tasks --watch`   | R2           |                  | client:watch, rpc:task.watch  | `apps/cli/src/commands/tasks.ts`                                                |
| b5 docs              | R2           |                  |                               | `docs/cli.md`                                                                   |

Derived:

- Edges: a1→a2, a1→a3; b1→b2; b2→b3; b2→b4; b3→b4; **a3→b3 (rpc:task.logs, across requirements)**.
- Reduction (display only) hides b2→b4.
- Conflict: a3 ⟂ b2 (`TaskRpcs.ts`). a1 and a2/a3 overlap on `runs/` but are ordered, so they do not conflict. The index lines of a1 and b1 give no conflict (append files).
- Parallel: b1 ∥ a2, b1 ∥ a3, b5 ∥ all.

```mermaid
flowchart LR
  a1 --> a2
  a1 --> a3
  b1 --> b2 --> b3 --> b4
  a3 -- rpc:task.logs --> b3
  a3 -. conflict: TaskRpcs.ts .- b2
  b5
```

With free edges (the agent writes the edges), b2 and a3 could run together and conflict in
`TaskRpcs.ts`. The fact model finds that conflict.

## Why facts, not free edges

| Option                                 | Agent gives                           | Code derives        | Verdict                                                                            |
| -------------------------------------- | ------------------------------------- | ------------------- | ---------------------------------------------------------------------------------- |
| Free edges                             | edges                                 | nothing             | no check of meaning                                                                |
| **Contracts + write footprint** (used) | provides, needs, uses, alters, writes | edges, conflicts    | testable rules                                                                     |
| Full action graph (reads too)          | the above + reads                     | + read conflicts    | too strict: each task has its own worktree, so a read never sees a half-done write |
| Petri net, scheduling solver           | places, durations                     | reachability, order | solves problems we do not have                                                     |

The model is a trace model (Mazurkiewicz): `∥` is the independence relation.
