# Task graph model (slice 6a spike)

Status: approved by the owner (2026-12-18) with the recommended answers to all decisions in section 9. Domain code: `Contract.ts`, `TaskSpec` facts, `TaskGraph.ts` (6a.1 interfaces PR).
v2: changed after a review by 4 reviewers (rules, scheduler and phase 2, SQLite and scope,
other models). Section 10 lists what changed.

## 1. Problem

Today the planning agent writes `dependsOn` edges freely. Code checks only keys and cycles. Code
cannot tell if an edge is correct, or if two tasks without an edge can safely run at the same time.
The plan also ignores pending work: unfinished tasks and requirements that are not planned yet.

Goal: the agent states **facts** about each task. Code makes the graph from the facts, with rules
that we can test.

## 2. Options

| Option                                             | Agent gives                           | Code derives       | Verdict                                                                            |
| -------------------------------------------------- | ------------------------------------- | ------------------ | ---------------------------------------------------------------------------------- |
| A. Free edges (today)                              | edges                                 | nothing            | no check of meaning                                                                |
| **B. Contracts + write footprint**                 | provides, needs, uses, alters, writes | edges, conflicts   | **recommended**                                                                    |
| C. Full Bernstein / Bazel action graph (reads too) | B + reads                             | B + read conflicts | too strict: each task has its own worktree, so a read never sees a half-done write |
| D. Petri net                                       | places, transitions                   | reachability       | tokens: a problem we do not have                                                   |
| E. Scheduling solver (RCPSP, ILP)                  | durations                             | optimal order      | we do not know durations                                                           |
| F. Merge everything (CRDT style)                   | nothing                               | nothing            | unsafe for meaning conflicts; used only for append files (§3.4)                    |
| G. Conflicts learned from git history              | nothing                               | likely conflicts   | a lint, not the model (§8)                                                         |

B is a trace model (Mazurkiewicz): `∥` is the independence relation. The task-contract graph is
the bipartite form of a hypergraph, so one contract with many users works.

## 3. Model B: formal rules

### 3.1 Sets

- `T`: tasks of the project that are not final: this plan, plus unfinished tasks of other
  requirements. Tasks of an older version of the same requirement are not in `T` (slice 8).
- `C`: contracts, `kind:name`, such as `rpc:task.watch`, `service:RunLog`, `step:migration-6`.
  Kinds are a closed list. Names are normal form (lower case kind, one separator).
- `P`: repository paths in one canonical form: relative, no `./`, `/`, `//` or `..` at the start
  or inside. A folder ends with `/`. A new folder can be a footprint; a folder that is already on
  `main` cannot, unless it is at least 3 levels deep.

### 3.2 Facts per task (from the agent)

| Fact              | Meaning                                                                | Checked                         |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------- |
| `provides(t) ⊆ C` | new contracts that `t` creates                                         | V1                              |
| `needs(t) ⊆ C`    | new contracts from other tasks that `t` uses                           | V2                              |
| `uses(t) ⊆ C`     | contracts on `main` that `t` uses                                      | not checked; only for conflicts |
| `alters(t) ⊆ C`   | contracts on `main` that `t` changes, renames or deletes               | conflicts                       |
| `writes(t) ⊆ P`   | paths that `t` creates, changes, renames (old and new path) or deletes | 6b diff                         |

### 3.3 Validity (else `InvalidPlan`, with near-miss names to fix spelling)

- V1 One provider: each contract has at most one provider in `T` (checked again in the store transaction).
- V2 No open need: each need has a provider in `T`. The error lists close names from `T`.
- V3 No self need: `provides(t) ∩ needs(t) = ∅`.
- V4 Acyclic: the edges below have no cycle (Kahn's algorithm).
- V5 Not empty: `writes(t) ≠ ∅`, or `t` provides a `step:` contract.
- V6 Size: 1 to 30 new tasks (decision 4, as now).
- V7 Paths are canonical (3.1). Facts only name contracts of the closed kinds.

### 3.4 Relations (all derived by code)

Let `W(t)` be `writes(t)` without the **append files** (below).
`p ⋈ q` iff `p = q`, or `p` is a folder and `q` starts with `p`, or the reverse.

1. **Dependency (edge)**: `s → t` iff `provides(s) ∩ needs(t) ≠ ∅`. The reason is the contract.
   Stored as the `edges` row `(from = t, to = s)`: "t waits for s".
2. **Conflict (no edge)**: `s ⟂ t` iff not `s ≤ t`, not `t ≤ s`, and one of:
   - `W(s) ⋈ W(t)` (same files), or
   - `alters(s) ∩ (needs(t) ∪ uses(t) ∪ alters(t)) ≠ ∅`, or the reverse (a contract changes under a user).
3. **Parallel**: `s ∥ t` iff not `s ≤ t`, not `t ≤ s`, and not `s ⟂ t`.

`(T, ≤)` is a partial order; `⟂` is mutual exclusion on top of it.

**Append files** are files where tasks only add lines: barrels (`src/index.ts`), `bun.lock`,
`package.json`, the migrations list. They are a fixed list in code. They give no conflict; the
runner rebases on `main` and runs the checks again before the PR. They still count for the 6b
diff check, with no need to declare them.

### 3.5 Ready rule (6b, not 6a)

`t` is ready iff R1 `t` is `planned`; R2 each `s → t` is met; R3 no open discussion names `t`;
R4 no task in flight (claimed to `in_review`) has `⟂` with `t`; R5 no older ready task has `⟂`
with `t` (age order, so a task with a large footprint does not starve).

R4 does not need to test `≤` in SQL: R2 makes every ancestor done. No deadlock: a task in flight
waits for nothing in the graph. `claim` uses `BEGIN IMMEDIATE` and checks R4 again.
Path overlap in SQL uses `substr(q, 1, length(p)) = p`, not `LIKE` (`_` and `%` are wildcards).

When is "met" and when does the R4 hold end? Owner decision (2026-12-17): when the provider's
PR is **mergeable with no issues**. See §3.7.

### 3.7 "Mergeable with no issues" (for the 6b plan)

A dependency `s → t` is met when `s` is `done`, or when all of these are true for the PR of `s`:

| #   | Condition                                                                              | Source              | Status                 |
| --- | -------------------------------------------------------------------------------------- | ------------------- | ---------------------- |
| M1  | The PR is open, and its head is the latest commit of branch `agent-os/<s>`             | forge API           | proposed               |
| M2  | No merge conflict with its base branch (Gitea `mergeable: true`)                       | forge API           | **confirmed by owner** |
| M3  | CI green: all required checks on the head commit are `success`; none pending or failed | forge commit status | **confirmed by owner** |
| M4  | The task's own checks passed (acceptance criteria): task status `verified` or later    | Store               | proposed               |
| M5  | No review asks for changes                                                             | forge reviews       | proposed               |
| M6  | No open discussion names `s`                                                           | Store               | proposed               |

Not needed: a human approval (that would be `done`).

Consequences:

- `t` branches from the branch of `s` (a stacked PR, as with `gh stack`). PRs merge in graph order.
- The Reconciler checks M1 to M6 and stores one flag on the task. If a condition becomes false
  later (for example a new conflict), `t` keeps running, but its PR does not merge until `s`
  is mergeable again; new dependents of `s` do not start.
- The same rule ends the R4 hold.
- PRs come only with the Reconciler (slice 7). Until then, 6b uses `done`.

### 3.6 Agent errors: what code finds

| Error                        | Effect                                     | Found by                                                                                                    |
| ---------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `writes` too large           | less parallel                              | V7 limits folders; a lint warns                                                                             |
| `writes` too small           | unsafe parallel                            | 6b diff check: if the extra path has no conflict, the footprint grows; else the task stops (§8, decision 5) |
| missing `needs`              | the agent may write its own copy or a stub | 6b: a diff that adds a contract that another task provides fails                                            |
| wrong contract name          | V2 fails                                   | `InvalidPlan` with close names; the agent tries again                                                       |
| `provides` that nobody needs | wrong name later                           | warning; `tasks` shows it                                                                                   |
| missing `alters`             | broken `main` after both merge             | rebase and checks on `main` before each merge (6b/7)                                                        |

So most errors are safe or found. A missing `alters` is found only late, at the check before merge.

## 4. Pending work

| Pending item                       | What the planner gets     | What code does                                           |
| ---------------------------------- | ------------------------- | -------------------------------------------------------- |
| Unfinished task, other requirement | title and its facts       | `provides` meet needs (cross edge); facts give conflicts |
| Locked requirement, not planned    | title and text, as a hint | nothing; no link                                         |
| Draft requirement                  | nothing                   | nothing                                                  |

## 5. Worked example (paths checked on `main`)

R1 "Stream task logs" is planned; `a1` is running. R2 "Watch tasks in the CLI" is the new plan.
`(+ index)` means it also adds a line to an append file.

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
- Conflict: a3 ⟂ b2 (`TaskRpcs.ts`). a1 and a2/a3 overlap on `runs/` but are ordered, so no conflict.
  The index lines of a1 and b1 give no conflict (append files).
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

With 3 slots: a1, b1, b5 run; then a2 and a3; b2 waits for a3 (conflict); then b2, b3, b4.
With free edges (option A), b2 and a3 could run together and conflict in `TaskRpcs.ts`.

## 6. Storage (one SQLite file, no migration)

- Facts go into `TaskSpec`: `provides`, `needs`, `uses`, `alters`, `writes`. `spec` is already a
  JSON column, so there is no migration, `history` records the facts with `task.planned`, and SQL
  reads them with `json_each(t.spec, '$.writes')`, as READY reads `discussions.blocks` now.
- `edges` stays. It is a cache, written only from `TaskGraph.derive`; the reason comes from the facts.
- Domain: `Contract`, canonical `RepoPath`, `APPEND_FILES`, and a pure `TaskGraph` module:
  `derive(plan, open) -> { edges, conflicts } | InvalidPlan`, `overlap`, `reduce`, `waves`.
  fast-check properties: no cycle, each edge has a reason, reduction keeps the closure, `⟂`
  symmetric, TS `overlap` equals the SQL test.

## 7. Scope and impact on PRs 74 and 75

6a stores the facts and the derived edges only. R4, R5, the diff check and footprint growth go
to 6b, because nothing runs tasks before 6b.

| PR                    | Change                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New "6a.1 interfaces" | Domain only: `TaskSpec` facts, `Contract`, `RepoPath`, `TaskGraph`, `Planner` input `openWork`; docs. No Store change. Owner approves before 74/75 change |
| 74 `PlannerAgent`     | New prompt (facts, not edges; lists open contracts); `planDraftProblem` calls `TaskGraph.derive`; Kahn code moves to `TaskGraph`                          |
| 75 `PlanningLive`     | Reads unfinished tasks for `openWork`; writes derived edges; lock **per project**; V1 again in the transaction                                            |
| 6b plan               | R4 and R5 in `readyTasks` and `claim`, diff check, footprint growth, append-file rebase                                                                   |

## 8. Slice 8 and later

- Contracts are the stable identity across a re-plan. A split gives the parent's facts to the
  children; V1 still holds. A new provider takes over the contracts of a failed task.
- Parent tasks, if we add them, are views (union of the children's facts), not scheduled nodes.
- Footprint growth (like the growing phase of two-phase locking): a run may add paths that have no
  conflict; only a real overlap stops it.
- Lint from git history: warn when two parallel tasks write files that often change together.
- A hold in `in_review` has no time limit: show a warning after an age limit (6b/7).
- Phase 2 (many devices, no shared DB): V1, the planning lock and `claim` need one authority per
  project: a leader device with a lease, or compare-and-swap refs on the forge. R4 can be best
  effort (a broken R4 costs a rebase); V1 must be strict.

## 9. Open decisions

| #   | Question                               | Recommended                                                                                                                                                                                          |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Use model B                            | Yes, v2 as above                                                                                                                                                                                     |
| 2   | Edges across requirements              | Allow. A failed provider blocks dependents the same way inside one requirement                                                                                                                       |
| 3   | Planning lock scope                    | **Per project**: a plan reads the project's open facts; two plans at once cannot see each other and can give two providers of one contract                                                           |
| 4   | Unplanned locked requirements          | Title and text as a hint only                                                                                                                                                                        |
| 5   | Diff outside `writes` (6b)             | Grow the footprint if no conflict, else stop the task. Not strict fail                                                                                                                               |
| 6   | Dependency met, and conflict hold ends | **Decided by owner (2026-12-17):** when the provider's PR is mergeable with no issues (§3.7, M1 to M6), with stacked branches. M2 (no conflict) and M3 (CI green) confirmed; M1, M4, M5, M6 proposed |
| 7   | Free `after` edges                     | No. Use a `step:` contract                                                                                                                                                                           |
| 8   | Scope of 6a                            | Facts and derived edges only; scheduler rules in 6b                                                                                                                                                  |

## 10. Changes from v1 (review findings, by severity)

High:

1. Contracts on `main` were not modelled: added `uses` and `alters`, with conflicts.
2. Shared files (barrels, lock file) made every pair conflict or fail the diff check: added append files.
3. Waiting for `done` makes each chain link one human review: decision 6 (stacked branches).
4. Starvation under R4: added R5 (age order).
5. "Missing needs make the build fail" was false: the agent stubs it. Added the duplicate-provide diff check and a weaker claim.
6. Example broke the repo layout (index lines, no `client/` folder): fixed.
7. Migration 3 already exists (main is at 5): dropped the table; facts go into `TaskSpec` JSON.

Medium: false `InvalidPlan` for contracts on `main` (`uses`, near-miss hints); paths not canonical
(V7); over-wide folders (V7); strict diff fail wastes runs (decision 5); re-plan blocked by V1
(older versions not in `T`); phase 2 needs one authority; R4 too early for 6a (moved to 6b);
6a.1 mixed interfaces and Store changes (now domain only).

Low: `LIKE` wildcards (use `substr`); edge row direction; `BEGIN IMMEDIATE` for claim; V5 allows
`step:` tasks; renames count both paths; no time limit on `in_review` holds.

What held: facts in, graph out; B over C, D, E; edges with reasons and acyclic; no deadlock;
R4 needs no `≤` test; claim re-check in one transaction; per-project lock; cross-requirement edges;
pure `TaskGraph` with property tests.
