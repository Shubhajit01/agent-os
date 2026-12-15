# Core state: where it lives and how it is kept

Status: design decided by the owner (2026-12-15). No code for it yet. It replaces ADR-9a to 9c
(signed per-event files on `refs/agent-os/state`).

Design doc with the full comparison of the two options:
[Agent OS: daemon-owned state, Gitea for code only](https://claude.ai/artifact/NNbzXoZPFk7VqZJER6jMKe).

## Decision

The daemon owns all Core state. The forge (Gitea) holds code only: the repo, branches and PRs.
Users see tasks and answer questions in Agent OS (CLI now, local GUI later), not in the forge.

| #   | Question                                     | Decision (owner, 2026-12-15)                                 |
| --- | -------------------------------------------- | ------------------------------------------------------------ |
| 1   | Who owns Core state                          | The daemon. Gitea for code and PRs only.                     |
| 2   | Event log or plain tables                    | Event log in SQLite                                          |
| 3   | Backup                                       | A simple copy outside the clone: `~/.agent-os/backups/<id>/` |
| 4   | Sign events in Phase 1                       | No. No signature, no hash chain (see "Cleanup" below).       |
| 5   | Export tasks to forge issues                 | No                                                           |
| 6   | Phase 2 claims (server order or server lock) | Decide in Phase 2                                            |
| 7   | Keep PRs for review                          | Yes. A task's result is one PR.                              |

## ADR changes

| ADR        | Before                                                                                   | Now                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| ADR-6      | Forge is the source of truth: issues = tasks, PRs = results, discussions = clarification | The daemon owns Core state. The forge holds code; PRs = results.                         |
| ADR-8      | Live state local; durable results go to the forge                                        | Durable state is local (Phase 1), with a server copy in Phase 2. Live state stays local. |
| ADR-9      | State in `.agent-os` as signed JSON                                                      | Append-only event table in SQLite. Signing is decided in Phase 2.                        |
| ADR-9a, 9b | Own git ref, one file per event                                                          | Dropped                                                                                  |
| ADR-9c     | Deletes are explicit events                                                              | Kept                                                                                     |
| Phase 2    | Thin server that stores nothing                                                          | Thin server that stores encrypted, ordered event rows it cannot read (direction only)    |

## Where each piece of data lives

| Data                                    | Gitea                                      | Project SQLite (Phase 1 truth)       |
| --------------------------------------- | ------------------------------------------ | ------------------------------------ |
| Code, branches                          | Repo, `agent-os/<task>/<attempt>` branches | Branch name in `task.claimed`        |
| Task result                             | PR (review, merge)                         | `pr.linked`, `task.done` events      |
| Requirements, versions, compiled schema | None                                       | Events                               |
| Task graph (DAG)                        | None                                       | Events + projection                  |
| Claims, leases                          | None                                       | Claim events; heartbeats in a table  |
| Questions (discussions) and answers     | None                                       | Events; shown in the CLI and GUI     |
| Verified                                | Optional commit status on the PR head      | `task.verified` event                |
| Discarded subtree                       | Open PRs closed by the Core                | `subtree.discarded` event            |
| Outbox (pending forge calls)            | None                                       | Table, same transaction as the event |
| Live agent output, ACP traces           | None                                       | `runs/<attempt>/` files + index      |
| Projections (ready queue, task view)    | None                                       | Tables, rebuilt from events          |
| Backup                                  | None                                       | Copy in `~/.agent-os/backups/<id>/`  |

One SQLite file per project: `<repo>/.agent-os/state.sqlite` (reached through the project link
`~/.agent-os/projects/<id>`). The `events` table is the truth. Every other table can be dropped
and rebuilt from it, except `leases` and run logs, which are disposable.

## The event log

Tables (`@effect/sql-sqlite-bun`):

- `events`: `seq` (local order), `id` (ULID), `type`, `v`, `occurred_at`, `actor`, `subject`,
  `correlation_id`, `causation_id`, `idempotency_key` (unique), `payload` (JSON).
  Append-only: SQLite triggers refuse UPDATE and DELETE.
- `outbox`: pending forge calls, keyed by idempotency key.
- Projections: `requirements`, `tasks`, `edges`, `claims`, `discussions`, `pr_links`.
- `leases`: heartbeats. Disposable.

One write path: `EventLog.record` runs one SQLite transaction. It inserts the event, applies it
to the projections, and inserts the outbox rows the use case gives. A crash leaves all or nothing.

Corruption: `Projector.verify` runs `PRAGMA integrity_check` and compares the projections with
a fresh replay. A person who edits the file by hand is not a threat we guard against on one
device (no hash chain, no signature).

Envelope: as in `Events.ts` today, with no `sig`. If Phase 2 signs events, it adds an optional
field then; old events stay valid.

### Event types

| Group       | Events                                                                                      | Change from `Events.ts` today                            |
| ----------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Requirement | `requirement.created`, `requirement.revised`, `requirement.compiled`                        | None                                                     |
| Discussion  | `discussion.opened` {blocks}, `discussion.resolved`                                         | None (no forge comment any more)                         |
| Planning    | `task.planned`, `task.edge.added`                                                           | None                                                     |
| Execution   | `task.claimed` (+ branch), `task.released` (reason: finished, expired, failed, cancelled)   | `attempt.started` and `attempt.abandoned` fold in        |
| Result      | `pr.linked`, `task.verified`, `task.done` (merged with commit, or no-change), `task.failed` | `pr.linked` replaces `task.pr.opened` and `forge.linked` |
| Change      | `subtree.discarded` (refs to PRs and commits)                                               | None                                                     |
| Keys        | None in Phase 1                                                                             | `key.added`, `key.rotated` removed until Phase 2         |

Forge facts enter the log as events: the `Reconciler` records `task.done` after it sees a merged
PR and checks with git that the merge commit is in the default branch. So replay needs no forge.

## Invariants

| #   | Invariant                 | How it holds                                                                                          |
| --- | ------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | One live claim            | `Claims` checks `claims` and `leases` in the same transaction as `task.claimed`.                      |
| 2   | Acyclic graph             | `Planner` and `Projector` refuse a cycle before the event is written.                                 |
| 3   | Traceable tasks           | `task.planned` names a requirement and version.                                                       |
| 4   | One task, one result      | One branch per attempt; `pr.linked` per attempt; `task.done` names the merged PR and commit.          |
| 5   | Append-only               | SQLite triggers refuse UPDATE and DELETE. ("Signed" in the design doc is dropped in Phase 1.)         |
| 6   | Deterministic replay      | Replay reads only `events`.                                                                           |
| 7   | Discarded means frozen    | `subtree.discarded` is written before the new plan. A late merge is logged; the task stays discarded. |
| 8   | Open questions block      | `readyTasks` leaves out tasks named by an open discussion (`discussion.opened`, not resolved).        |
| 9   | No duplicate side effects | Outbox row in the event's transaction. `findPullRequestByBranch` before `openPullRequest`.            |

## Crash windows

| Crash happens                                 | State left behind       | Recovery                                                       |
| --------------------------------------------- | ----------------------- | -------------------------------------------------------------- |
| Inside `EventLog.record`                      | Nothing (rolled back)   | None needed                                                    |
| After `task.claimed`, before the agent starts | Claim, no work          | Lease expires: `task.released` (expired)                       |
| While the agent runs                          | Branch, partial commits | Lease expires; the next attempt gets a new branch              |
| After the push, before the PR                 | Outbox row, no PR       | `Outbox.drain`: `findPullRequestByBranch`, then open           |
| After the PR, before `pr.linked`              | Outbox row, PR exists   | `findPullRequestByBranch` finds it; record `pr.linked`         |
| A person merges while the daemon is off       | Merged PR               | `Reconciler` at start-up records `task.done`                   |
| SQLite file corrupt                           | Integrity check fails   | Restore the last backup, then `Reconciler` finds PRs by branch |
| Clone deleted or disk lost                    | Nothing                 | Restore from backup (Phase 1), from the server (Phase 2)       |
| Forge down                                    | Outbox rows wait        | Agents keep running; PRs open later                            |

## Flows

### Record any change (the one write path)

```mermaid
sequenceDiagram
  participant U as Use case
  participant L as EventLog
  participant E as EventStore
  participant R as Projector
  participant O as Outbox
  U->>L: record(body, options, outbox entries?)
  L->>E: BEGIN
  L->>E: append(event, prev_hash -> hash)
  L->>R: apply(event), same transaction
  L->>O: enqueue(entry), same transaction
  L->>E: COMMIT
```

### Init a project (slice 3 part 2)

```mermaid
sequenceDiagram
  participant P as Projects
  participant E as EventStore
  participant B as Backup
  P->>E: open(project): create state.sqlite, run migrations
  P->>E: init(project row: id, forge repo)
  P->>B: schedule(project)
```

### Claim, run, open a PR (slice 6)

```mermaid
sequenceDiagram
  participant S as Scheduler
  participant C as Claims
  participant T as TaskRunner
  participant G as Git
  participant L as EventLog
  participant O as Outbox
  participant F as ForgeApi
  S->>C: claim(task, ttl) -> Lease{attemptId, branch}
  T->>G: push agent-os/task/attempt
  T->>L: record(task.verified, outbox: OpenPullRequest)
  O->>F: findPullRequestByBranch(branch)
  O->>F: openPullRequest, only if none
  O->>L: record(pr.linked)
  T->>C: release(attempt, finished)
```

### See a merge (slice 7)

```mermaid
sequenceDiagram
  participant RC as Reconciler
  participant F as ForgeApi
  participant G as Git
  participant L as EventLog
  RC->>F: listPullRequests(linked, state all)
  F-->>RC: PR 12 merged, mergeCommit
  RC->>G: fetch, isAncestor(mergeCommit, default branch)
  RC->>L: record(task.done merged, pr 12, commit)
```

### Start-up and restore (slice 9)

```mermaid
sequenceDiagram
  participant M as DaemonMain
  participant R as Projector
  participant B as Backup
  participant RC as Reconciler
  participant C as Claims
  participant O as Outbox
  M->>R: verify(project): integrity_check + replay
  alt corrupt or missing
    M->>B: restore(latest)
  end
  M->>RC: reconcile: PRs by branch, merges
  M->>C: expireStale -> task.released(expired)
  M->>O: drain(project)
```

## Product changes

| Area                          | Before                                      | Now                                                                   |
| ----------------------------- | ------------------------------------------- | --------------------------------------------------------------------- |
| Where people see tasks        | Forge issues                                | Agent OS CLI now, local GUI later. The forge shows code and PRs only. |
| Where people answer questions | Forge discussions                           | `agent-os discuss` in the CLI, an inbox in the GUI                    |
| Where people review results   | PR in the forge                             | Unchanged                                                             |
| GUI priority                  | Nice to have                                | Higher: task list, DAG view and question inbox are the main surface   |
| Offline use                   | Degraded when the forge is down             | Full, except opening PRs and seeing merges                            |
| Backup                        | The forge held state                        | Automatic copy, `agent-os backup` and `agent-os restore`              |
| Teams (Phase 2)               | Follow work in the forge without Agent OS   | Teammates need the Agent OS web app                                   |
| Other forges                  | Large adapter (issues, labels, discussions) | Small adapter: repo, push, PRs                                        |

## Phase 2 (direction only, nothing built in Phase 1)

The server is an ordered, encrypted log relay. For each project it stores event rows it cannot
read and gives each one a global sequence number. Devices push new rows, pull rows after their
last sequence number, and replay in server order. How claims from two offline devices are
settled, and whether events are signed, is decided in Phase 2.

Phase 1 keeps the door open: ULID event IDs, a unique idempotency key per event, and replay
rules that do not depend on the local `seq`.

## Cleanup (owner, 2026-12-15): keep only what a current slice uses

Rule: **a live Layer holds only what a current use case calls.** No stubs that fail "until slice
N", and no fields or methods for Phase 2. Interface-only modules for later slices (agent,
requirement, planning, execution, state) stay as the design map; each is checked again when its
slice starts.

Removed as dead design: signing (`Signer`, `KeyStore`, `Signature`, `KeyId`, `key.*` events),
the `refs/agent-os/state` manifest and `EventStore.sync`, forge issues and comments
(`createIssue`, `comment`, outbox `CreateIssue`/`Comment`, `forge.linked`, the `write:issue`
token scope), the hash chain. Removed as dead code: PR calls stubbed until slice 6, the git
worktree calls with no caller yet, `EventType`, `taskBranch`. They come back with the slice that
calls them.

## Interface changes (next PR, after approval)

- `domain/Events.ts`: the event set above (`pr.linked`; no `attempt.*`, `task.pr.opened`).
- `ledger/EventStore`: on SQLite; `init(project)`, `append`, `readAll`.
- `ledger/EventLog`: adds `transaction`; `record` and `Outbox.enqueue` inside it share one SQLite
  transaction.
- `state/Projector.verify`: `integrity_check` + replay.
- `state/Backup` (new): `backup`, `restore` (the newest copy).
- `forge/Outbox`: `OpenPullRequest` only (later `ClosePullRequest`).
- `requirement/Discussions`: no forge comment; `discussion.*` RPCs unchanged.
- Slice 6 adds the PR calls to `ForgeApi` and the worktree calls to `Git`. Slice 7 adds
  `listPullRequests`, `Git.fetch` and `Git.isAncestor` for the `Reconciler`.
