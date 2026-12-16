# Core state: where it lives and how it is kept

Status: design decided by the owner (2026-12-15). Live Layer: `ProjectStateStoreSqlite` (`state/live/`). It replaces ADR-9a to 9c
(signed per-event files on `refs/agent-os/state`).

Design doc with the full comparison of the options:
[Agent OS: daemon-owned state, Gitea for code only](https://claude.ai/artifact/NNbzXoZPFk7VqZJER6jMKe).
This file wins where the two differ (plain tables, no outbox, one file, no backup service).

## Decision

The daemon owns all Core state. The forge (Gitea) holds code only: the repo, branches and PRs.
Users see tasks and answer questions in Agent OS (CLI now, local GUI later), not in the forge.

| #   | Question                     | Decision (owner, 2026-12-15)                                         |
| --- | ---------------------------- | -------------------------------------------------------------------- |
| 1   | Who owns Core state          | The daemon. Gitea for code and PRs only.                             |
| 2   | Event log or plain tables    | Plain tables, with a status column. No event log, no replay.         |
| 3   | Where the file is            | One SQLite file for all projects: `~/.agent-os/agent-os.sqlite`      |
| 4   | Backup                       | No backup service. A copy of the file before each migration only.    |
| 5   | Outbox                       | No. PRs open from task status (see "Open a PR").                     |
| 6   | Sign changes in Phase 1      | No. No signature, no hash chain.                                     |
| 7   | Export tasks to forge issues | No                                                                   |
| 8   | Phase 2 sync and claims      | Own design in Phase 2. Phase 2 moves the state off the local device. |
| 9   | Keep PRs for review          | Yes. A task's result is one PR.                                      |

## ADR changes

| ADR        | Before                                                                                   | Now                                                                 |
| ---------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| ADR-6      | Forge is the source of truth: issues = tasks, PRs = results, discussions = clarification | The daemon owns Core state. The forge holds code; PRs = results.    |
| ADR-8      | Live state local; durable results go to the forge                                        | Durable state is local in Phase 1; Phase 2 moves it off the device. |
| ADR-9      | State in `.agent-os` as signed JSON                                                      | Plain SQLite tables in `~/.agent-os/agent-os.sqlite`.               |
| ADR-9a, 9b | Own git ref, one file per event                                                          | Dropped                                                             |
| ADR-9c     | Deletes are explicit events                                                              | Kept as: a task is never deleted, it is set to `discarded`.         |
| Phase 2    | Thin server that stores nothing                                                          | The server holds the state. Design later.                           |

## Where each piece of data lives

| Data                                   | Gitea                                        | `~/.agent-os/agent-os.sqlite` (Phase 1 truth)          |
| -------------------------------------- | -------------------------------------------- | ------------------------------------------------------ |
| Code, branches                         | Repo, one branch per task: `agent-os/<task>` | `tasks.attempts` counts the attempts                   |
| Task result                            | PR (review, merge)                           | `tasks.pr_number`, `tasks.pr_url`, `tasks.status`      |
| Requirements and their structured form | None                                         | `requirements`, `requirement_messages` (the chat)      |
| Task graph (DAG)                       | None                                         | `tasks.parent`, `edges`                                |
| Claims, leases                         | None                                         | `tasks.claimed_by`, `tasks.lease_until`                |
| Questions (discussions) and answers    | None                                         | `discussions`; shown in the CLI and GUI                |
| Why a task ended                       | None                                         | `tasks.status` (done, failed, discarded), `tasks.note` |
| Who changed what, and when             | None                                         | `history` (append-only)                                |
| Live agent output, ACP traces          | None                                         | Files in `~/.agent-os/runs/<project>/`                 |

Nothing is in the clone. Each row has a `project_id`. One file gives one migration path.

## Local records (owner, 2026-12-15: everything goes in the SQLite file)

The device's own records are tables of the same file (migration `2_local_records`), not JSON
files. The file and its `-wal` and `-shm` files have mode 0600. `StateDatabaseSqlite` opens and migrates the file once; each Layer that keeps state uses
that `SqlClient` and defines its row schema from its domain model (`sql/` helpers).

| Table                  | Was                   | Layer                                    |
| ---------------------- | --------------------- | ---------------------------------------- |
| `device` (one row)     | `device.json`         | `DeviceIdentitySqlite`                   |
| `projects`             | `projects/<id>.json`  | `ProjectRegistrySqlite`                  |
| `forge` (one row)      | `forge.json`          | `ForgeConnectionStoreSqlite` (no token)  |
| `file_secrets_consent` | `secret-backend.json` | `SecretBackendChoice` (consent to files) |
| `agents`               | (new, slice 4)        | `Agents` (`AgentsSqlite`)                |

These stay files, on purpose:

| File                         | Why                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `.agent-os-home`             | The consent marker; checked before the database may be opened.                                     |
| `secrets/<key>`              | Token fallback (Linux without libsecret). Secrets never go in the database.                        |
| `daemon.pid`, `daemon.sock`  | Process lock and socket; they must work when the database is locked or bad.                        |
| `daemon.log`                 | The CLI shows it when the daemon does not start; the database can be why.                          |
| `forge/gitea/`               | Gitea's own data (repos, its own database), mounted into the container.                            |
| `agent-os.sqlite.before-<n>` | The copy made before a migration.                                                                  |
| `runs/<project>/` (slice 4)  | Agent run logs and ACP traces: large streamed text, deleted by age, not state (owner, 2026-12-15). |

Files from before this change are not imported: run `agent-os setup`, `agent-os forge setup`
and `agent-os init` again (pre-release, no users yet).

## Tables

`@effect/sql-sqlite-bun`, one file, `PRAGMA foreign_keys = ON`, WAL mode. Each table has
one Effect Schema in `state/live/rows.ts` that maps a row to the domain model in both
directions (snake_case columns derived from the field names, NULL to absent, JSON columns, millis to DateTime).
`SqlSchema` decodes every query result straight to domain models; there are no mapping
functions. A task's `dependsOn` and `pr` come from computed columns (`TASK_COLUMNS`). The tables are plain DDL in `state/live/migrations.ts`, run by
`SqliteMigrator`. A test checks that each table has exactly the columns of its schema.

Decision (owner, 2026-12-15): pure Effect, no Drizzle for now. Only the Drizzle 1.0 release
candidate supports Effect 4 (`@effect/sql-drizzle` is Effect 3 only), and drizzle-kit would add
generated SQL and snapshots for six tables. Revisit when Drizzle 1.0 with Effect 4 support is
stable, or when the queries get more complex; the change then touches only `ProjectStateStoreSqlite`.

- `requirements`: `project_id`, `id`, `version` (always 1), `text`, `status`, `structured`
  (JSON), `locked_at`.
- `requirement_messages`: `project_id`, `requirement_id`, `seq`, `role` (`user` or `agent`),
  `text`, `at`. The refinement chat ([requirement-refinement.md](requirement-refinement.md)).
- `tasks`: `project_id`, `id`, `requirement_id`, `requirement_version`, `parent`, `spec` (JSON),
  `status`, `claimed_by`, `lease_until`, `attempts`, `pr_number`, `pr_url`, `note`.
- `edges`: `project_id`, `from`, `to` (`from` waits for `to`).
- `discussions`: `project_id`, `id`, `requirement_id`, `question`, `blocks` (JSON), `status`,
  `answer`.
- `history`: `project_id`, `subject` (task, requirement or discussion ID), `at`, `actor`, `change` (JSON). Append-only: triggers
  refuse UPDATE and DELETE, except `ProjectRegistry.forget`, which deletes the project record and
  all rows of the project (history included) in one transaction, for `agent-os projects forget`. A record for people, not a source of state.

One write path: `ProjectStateStore.apply(project, change, actor)` runs one transaction. It checks the change
against the current rows, updates the tables, and appends one `history` row. A crash leaves
all or nothing. `ProjectStateStore.transaction` groups several changes (a plan, a discarded subtree).

Migrations run when the daemon starts. Before a migration, the ProjectStateStore copies the file to
`agent-os.sqlite.before-<version>`. That is the only backup. Restore is a manual file copy.

### Changes (`domain/Changes.ts`)

| Group       | Changes                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Requirement | `requirement.created`, `requirement.message`, `requirement.shaped`, `requirement.locked`                  |
| Discussion  | `discussion.opened` {blocks}, `discussion.resolved`                                                       |
| Planning    | `task.planned`, `task.edge.added`                                                                         |
| Execution   | `task.claimed` (holder, lease; attempts + 1), `task.released` (back to planned, optional note)            |
| Result      | `task.verified`, `pr.linked` (number, url), `task.done` (merged with commit, or no-change), `task.failed` |
| Change      | `task.discarded`, one per task of the old subtree, in one transaction                                     |

Forge facts enter as changes: the `Reconciler` applies `task.done` after it sees a merged PR
and checks with git that the merge commit is in the default branch.

## Task status

`planned` -> `claimed` -> `running` -> `verified` -> `in_review` -> `done`. Any open status ->
`failed` or `discarded`. `claimed`/`running` -> `planned` on `task.released`. `done`, `failed`
and `discarded` are final: `apply` refuses any change to them (`InvalidChange`). The status says
why a task ended; there is no reason enum.

## Invariants

| #   | Invariant                 | How it holds                                                                                               |
| --- | ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | One live claim            | `ProjectStateStore.claim` checks `claimed_by` and `lease_until` in the same transaction as `task.claimed`. |
| 2   | Acyclic graph             | `Planner` and `ProjectStateStore.apply` (`task.edge.added`) refuse a cycle (`CycleDetected`).              |
| 3   | Traceable tasks           | `task.planned` names a requirement and version.                                                            |
| 4   | One task, one result      | One branch per task; one PR per task (`pr_number`); `task.done` names the merge commit.                    |
| 5   | History kept              | `history` is append-only (triggers); only forgetting the whole project deletes it.                         |
| 6   | Deterministic             | The tables are the state; no replay. Tests use a seeded `IdGenerator` and `TestClock`.                     |
| 7   | Discarded means frozen    | `task.discarded` is applied before the new plan; final statuses refuse all changes.                        |
| 8   | Open questions block      | `readyTasks` leaves out tasks named by an open discussion.                                                 |
| 9   | No duplicate side effects | The Reconciler looks for a PR on the task branch before it opens one.                                      |

## Crash windows

| Crash happens                                 | State left behind       | Recovery                                                       |
| --------------------------------------------- | ----------------------- | -------------------------------------------------------------- |
| Inside `ProjectStateStore.apply`              | Nothing (rolled back)   | None needed                                                    |
| After `task.claimed`, before the agent starts | Claim, no work          | Lease expires: `task.released`                                 |
| While the agent runs                          | Branch, partial commits | Lease expires; the next attempt continues on the same branch   |
| After `task.verified`, before the PR          | Verified, no PR         | Reconciler: no PR on the branch, so it opens one               |
| After the PR, before `pr.linked`              | PR exists, not linked   | Reconciler finds the PR by branch and applies `pr.linked`      |
| A person merges while the daemon is off       | Merged PR               | Reconciler at start-up applies `task.done`                     |
| Failed migration                              | Old file copied         | Copy `agent-os.sqlite.before-<version>` back by hand           |
| Disk lost                                     | Nothing                 | Code and PRs are in Gitea; tasks are lost (Phase 2 fixes this) |
| Forge down                                    | Verified tasks wait     | Agents keep running; the Reconciler opens PRs later            |

## Flows

### Apply any change (the one write path)

```mermaid
sequenceDiagram
  participant U as Use case
  participant S as ProjectStateStore
  U->>S: apply(project, change, actor)
  S->>S: BEGIN
  S->>S: check rows (claim, cycle, final status)
  S->>S: update tables
  S->>S: insert history row
  S->>S: COMMIT
```

### Claim and run (slice 6)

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

### Open a PR (no outbox)

```mermaid
sequenceDiagram
  participant RC as Reconciler
  participant S as ProjectStateStore
  participant F as ForgeApi
  RC->>S: tasks with status verified
  RC->>F: findPullRequestByBranch(agent-os/<task>)
  alt none
    RC->>F: openPullRequest
  end
  RC->>S: apply(pr.linked {number, url})
```

The Reconciler runs at start-up, after each change, and on a timer.

### See a merge (slice 7)

```mermaid
sequenceDiagram
  participant RC as Reconciler
  participant F as ForgeApi
  participant G as Git
  participant S as ProjectStateStore
  RC->>S: tasks with status in_review
  RC->>F: getPullRequest(pr_number)
  F-->>RC: merged, mergeCommit
  RC->>G: fetch, isAncestor(mergeCommit, default branch)
  RC->>S: apply(task.done merged, commit)
```

### Start-up (slice 9)

```mermaid
sequenceDiagram
  participant M as DaemonMain
  participant S as ProjectStateStore
  participant RC as Reconciler
  M->>S: open ~/.agent-os/agent-os.sqlite
  alt migration needed
    S->>S: copy file to agent-os.sqlite.before-<version>, migrate
  end
  M->>S: expireStale -> task.released
  M->>RC: reconcile: open PRs for verified tasks, see merges
```

## Init: nothing in the clone (done after PR 41)

`agent-os init` writes no folder and no git exclude entry in the repo. The project record (id,
repo path, forge repo, clone URL) is a row of the `projects` table. A command run in a repo
finds its project by repo path, then by the `agent-os` remote URL if the clone moved.
DeviceGuard allows writes only under `~/.agent-os/`; the project links are gone.
`agent-os projects forget` calls `ProjectRegistry.forget`: one transaction deletes the record and
all the project's rows, history included (owner, 2026-12-15 and 2026-12-16). The daemon wires
`ProjectStateStoreSqlite` into `PlatformLive`.
`init --forge-repo <name>` brings the project back with a new ID.

## Product changes

| Area                          | Before                                      | Now                                                                   |
| ----------------------------- | ------------------------------------------- | --------------------------------------------------------------------- |
| Where people see tasks        | Forge issues                                | Agent OS CLI now, local GUI later. The forge shows code and PRs only. |
| Where people answer questions | Forge discussions                           | `agent-os discuss` in the CLI, an inbox in the GUI                    |
| Where people review results   | PR in the forge                             | Unchanged                                                             |
| GUI priority                  | Nice to have                                | Higher: task list, DAG view and question inbox are the main surface   |
| Offline use                   | Degraded when the forge is down             | Full, except opening PRs and seeing merges                            |
| Backup                        | The forge held state                        | None in Phase 1 (copy before migrations only); Phase 2 holds state    |
| The repo clone                | Held `.agent-os/`                           | Holds nothing of Agent OS but the `agent-os` remote                   |
| Teams (Phase 2)               | Follow work in the forge without Agent OS   | Teammates need the Agent OS web app                                   |
| Other forges                  | Large adapter (issues, labels, discussions) | Small adapter: repo, push, PRs                                        |

## Phase 2 (direction only, nothing built in Phase 1)

State moves off the device to the Phase 2 server; there is no local copy in the end. How devices
sync and how claims from two devices are settled needs its own design then. Phase 1 adds nothing
for it.

## Cleanup (owner, 2026-12-15): keep only what a current slice uses

Rule: **a live Layer holds only what a current use case calls.** No stubs that fail "until slice
N", and no fields or methods for Phase 2. Interface-only modules for later slices (agent,
requirement, planning, execution, state) stay as the design map; each is checked again when its
slice starts.

Removed as dead design: signing, the `refs/agent-os/state` manifest, forge issues and comments,
the hash chain, then (plain tables) the event log, `EventStore`, `EventLog`, `Projector`, replay,
`Outbox`, `Backup`, `Claims`, the `claims`, `leases` and `pr_links` tables, attempt IDs and
per-attempt branches, `ReleaseReason`, `DiscardedWork`, `TaskFrozen`.

## Interfaces (PR 41)

- `domain/Changes.ts`: `Change` (the set above) and `HistoryEntry`. `Task` has the claim, PR and
  note columns; `Lease`, `AttemptId`, `EventId` are gone.
- `state/ProjectStateStore`: one service: `apply`, `transaction`, `claim`, `heartbeat`, `expireStale`, and
  reads (`requirement(s)`, `task(s)`, `readyTasks`, `openDiscussions`, `history`). Errors:
  `StateError`; `ChangeError` = `InvalidChange | CycleDetected | StateError`.
- `execution/TaskRunner.run(project, task)`, `execution/Reconciler` (status-driven PRs).
- `agent/RunLog`: keyed by task and attempt number.
- Slice 6 adds the PR calls to `ForgeApi` and the worktree calls to `Git`. Slice 7 adds
  `getPullRequest`, `Git.fetch` and `Git.isAncestor` for the `Reconciler`.
