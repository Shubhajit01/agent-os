# Core state

The daemon owns all Core state. The forge (Gitea) holds code only: the repo, branches and PRs.
Users see tasks and answer questions in Agent OS (CLI now, local GUI later), not in the forge.

## Model

| Question            | Answer                                                                  |
| ------------------- | ----------------------------------------------------------------------- |
| Who owns Core state | The daemon.                                                             |
| Event log or tables | Plain tables with a status column. No event log, no replay, no signing. |
| Where               | One SQLite file for all projects: `~/.agent-os/agent-os.sqlite`.        |
| Backup              | A copy of the file before each migration. No backup service.            |
| Forge issues        | None. A task's result is one PR; the forge shows code and PRs only.     |

## Where each piece of data lives

| Data                                   | Gitea                                        | `~/.agent-os/agent-os.sqlite`                          |
| -------------------------------------- | -------------------------------------------- | ------------------------------------------------------ |
| Code, branches                         | Repo, one branch per task: `agent-os/<task>` | `tasks.attempts` counts the attempts                   |
| Task result                            | PR (review, merge)                           | `tasks.pr_number`, `tasks.pr_url`, `tasks.status`      |
| Requirements and their structured form | None                                         | `requirements`, `requirement_messages` (the chat)      |
| Task graph (DAG)                       | None                                         | `tasks.parent`, `edges`                                |
| Claims, leases                         | None                                         | `tasks.claimed_by`, `tasks.lease_until`                |
| Questions and answers                  | None                                         | `discussions`                                          |
| Why a task ended                       | None                                         | `tasks.status` (done, failed, discarded), `tasks.note` |
| Who changed what, and when             | None                                         | `history` (append-only)                                |
| Live agent output, ACP traces          | None                                         | Files in `~/.agent-os/runs/<project>/`                 |

The repo clone holds only git refs (`refs/agent-os/`). Each row has a `project_id`. One file gives one migration path.

## Device records

The device's own records are tables of the same file. The file and its `-wal` and `-shm` files have
mode 0600. `StateDatabaseSqlite` opens and migrates the file once. Each Layer that keeps state uses
that `SqlClient` and defines its row schema from its domain model (`sql/` helpers).

| Table                       | Holds                                                                                                      | Layer                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `device` (one row)          | device ID and name                                                                                         | `DeviceIdentitySqlite`          |
| `projects`                  | project records                                                                                            | `ProjectRegistrySqlite`         |
| `forge` (one row)           | forge connection (no token)                                                                                | `ForgeConnectionStoreSqlite`    |
| `file_secrets_consent`      | consent to keep secrets in files                                                                           | `SecretBackendChoice`           |
| `agents`                    | connected agents                                                                                           | `AgentsSqlite`                  |
| `settings`                  | device settings the user set                                                                               | `SettingsSqlite`                |
| `agent_runs`                | what each start of an agent used ([spending.md](spending.md))                                              | `SpendingSqlite`                |
| `requirement_chat_sessions` | the agent session that the next reply of a requirement chat continues ([requirements.md](requirements.md)) | `RequirementChatSessionsSqlite` |
| `project_commands`          | the install command and the checks that the user confirmed ([execution.md](execution.md))                  | `CommandsOfProjectsSqlite`      |

These stay files, on purpose:

| File                         | Why                                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `.agent-os-home`             | The consent marker. It is checked before the database may be opened.                                          |
| `secrets/<key>`              | Token fallback (Linux without libsecret). Secrets never go in the database.                                   |
| `daemon.pid`, `daemon.sock`  | Process lock and socket. They must work when the database is locked or bad.                                   |
| `daemon.log`                 | The CLI shows it when the daemon does not start. The database can be why. See [daemon-log.md](daemon-log.md). |
| `forge/gitea/`               | Gitea's own data (SQLite DB, repositories, config, logs).                                                     |
| `agent-os.sqlite.before-<n>` | The copy made before a migration.                                                                             |
| `runs/<project>/`            | Agent run logs and ACP traces: large streamed text, deleted by age, not state.                                |

## Tables

`@effect/sql-sqlite-bun`, one file, `PRAGMA foreign_keys = ON`, WAL mode. Each table has one Effect
Schema in `state/live/rows.ts` that maps a row to the domain model in both directions (snake_case
columns derived from the field names, NULL to absent, JSON columns, millis to DateTime). `SqlSchema`
decodes every query result straight to domain models. A task's `dependsOn` and `pr` come from
computed columns (`TASK_COLUMNS`). The tables are plain DDL in `state/live/migrations.ts`, run by
`SqliteMigrator`. A test checks that each table has exactly the columns of its schema.

The code uses pure Effect, not Drizzle: `@effect/sql-drizzle` is Effect 3 only, and drizzle-kit would
add generated SQL and snapshots. A change to Drizzle touches only `ProjectStateStoreSqlite`.

- `requirements`: `project_id`, `id`, `number`, `version` (always 1), `text`, `name` (what the user calls it, NULL at first), `status`, `structured` (JSON), `locked_at`, `replaces`, `replaced_by`.
- `requirement_messages`: `project_id`, `requirement_id`, `seq`, `role` (`user` or `agent`), `text`, `at`. The refinement chat.
- `tasks`: `project_id`, `id`, `number`, `requirement_id`, `requirement_version`, `parent`, `spec` (JSON, the task facts), `status`, `claimed_by`, `lease_until`, `attempts`, `attempts_before_last_retry`, `failed_attempts`, `pr_number`, `pr_url`, `pull_request_text` (JSON, from `task.verified`), `rework_rounds`, `pr_closed_at`, `note`.
- `edges`: `project_id`, `from`, `to` (`from` waits for `to`). A cache, written only from `TaskGraph.deriveDependenciesAndConflicts`.
- `discussions`: `project_id`, `id`, `requirement_id`, `question`, `blocks` (JSON), `status`, `answer`.
- `history`: `project_id`, `subject` (task, requirement or discussion ID), `at`, `actor`, `change` (JSON). Append-only: triggers refuse UPDATE and DELETE. Only `ProjectRegistry.forget` deletes rows, for the whole project in one transaction. `history` is a record for people, not a source of state.
- `projects`, `device`, `forge`, `file_secrets_consent`, `agents`, `settings`: see above.

### Numbers

People call a requirement `REQ-3` and a task `TASK-12` (`requirementNumberText`, `taskNumberText` in
`domain/WorkNumbers.ts`). The store gives the number when it adds the row: 1, 2, 3 and so on in each
project, one count for requirements and one for tasks. A number never changes and is never used again,
because no row is deleted while its project stays. The ID stays the key in the code, the tables and
the branch names.

### Writes

One write path: `ProjectStateStore.applyChange(project, change, actor)` runs one transaction. It checks the
change against the current rows, updates the tables, and appends one `history` row. A crash leaves
all or nothing. `ProjectStateStore.transaction` groups several changes (a plan). After the commit,
the store publishes each change as `ProjectChangeApplied` to `DaemonEvents` (daemon memory only),
which the GUI watches with `daemon.watch`. Inside `transaction` the changes wait for the outer
commit; a rollback publishes nothing.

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
  S->>S: publish ProjectChangeApplied (DaemonEvents)
```

Migrations run when the daemon starts. Before a migration, the store copies the file to
`agent-os.sqlite.before-<version>`. That is the only backup. Restore is a manual file copy.

A file with a migration that this agent-os does not know (a newer agent-os migrated it) fails with
`DatabaseFromNewerAgentOs`, and nothing is changed. The message gives two ways:

- Install the newer agent-os again.
- Go back: stop the daemon, replace `agent-os.sqlite` with `agent-os.sqlite.before-<n>` (the smallest
  `n` above the last migration this agent-os knows), and remove `agent-os.sqlite-wal` and
  `agent-os.sqlite-shm`. All changes after that copy are lost. With no such copy, there is no way back.

## Changes (`domain/Changes.ts`)

| Group       | Changes                                                                                                                                                                                                                                                                                                                       |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requirement | `requirement.created` {replaces?}, `requirement.message`, `requirement.shaped`, `requirement.locked`, `requirement.replaced` {by}, `requirement.cancelled`, `requirement.discarded` (a draft), `requirement.renamed` {name}, `requirement.effortLimit.changed` {effortLimit}, `requirement.modelChoice.changed` {modelChoice} |
| Discussion  | `discussion.opened` {blocks}, `discussion.resolved`                                                                                                                                                                                                                                                                           |
| Planning    | `task.planned`, `task.edge.added`, `task.edge.removed` (only to a discarded task), `requirement.plan.approval.asked`, `requirement.plan.approved` (Careful)                                                                                                                                                                   |
| Execution   | `task.claimed` (holder, lease; attempts + 1), `task.started` (attempt), `task.footprint.grown` (paths added to `writes`), `task.attempt.failed` (an error of the agent: back to planned, `failed_attempts` + 1), `task.released` (back to planned, optional note)                                                             |
| Result      | `task.verified` (PR title and body), `pr.linked` (number, url), `task.done` (merged with commit, or no change), `task.failed`, `task.retried` (the user: failed to planned), `task.rework.needed` (back to planned)                                                                                                           |
| Change      | `task.discarded` (any unfinished status), `pr.closed` (the PR of a discarded task: it records the forge)                                                                                                                                                                                                                      |

## Task status

```mermaid
stateDiagram-v2
  [*] --> planned: task.planned
  planned --> claimed: task.claimed
  claimed --> planned: task.released, task.attempt.failed
  claimed --> running: task.started
  running --> planned: task.released, task.attempt.failed
  running --> verified: task.verified
  verified --> in_review: pr.linked
  running --> done: task.done (no change)
  running --> failed: task.failed
  in_review --> done: task.done (merged)
  in_review --> planned: task.rework.needed
  planned --> discarded: task.discarded (from any unfinished status)
  done --> [*]
  failed --> planned: task.retried (the user)
  failed --> [*]
  discarded --> [*]
```

Any open status goes to `failed` or `discarded`. `done`, `failed` and `discarded` are final:
`applyChange` refuses any change to them (`InvalidChange`), except `task.retried`, with which the user plans a failed
task again ([execution.md](execution.md)), and `pr.closed`, which records the forge. The status says why a task ended; there is no
reason enum. `ready` is not stored: a task is ready when it is `planned`, all its dependencies are
done, no open discussion names it, its requirement is not `waiting_for_approval`, no task in flight (`claimed` to `in_review`) conflicts with it
(R4), and no older candidate conflicts with it (R5). R1 to R3 are SQL; R4 and R5 are
`TaskGraph.keepReadyTasksWithNoConflict` (conflicts as in [planning.md](planning.md)). An older candidate held by R4
still holds younger ones, so a task with a large footprint is not passed over.

## Requirement status

The store derives the status each time a change touches the requirement (`refreshRequirement`),
except `replaced`, `cancelled` and `discarded`: they are set by their change and never change again.
`waiting_for_approval` is set by `requirement.plan.approval.asked` (only when no task of it has
started) and stays until `requirement.plan.approved`.

| Status                 | When                                                                   |
| ---------------------- | ---------------------------------------------------------------------- |
| `draft`                | Created; in refinement. The chat and the structured form can change    |
| `blocked`              | A discussion about it is open (nothing opens one now)                  |
| `locked`               | The user locked it. The structured form is fixed. No tasks yet         |
| `waiting_for_approval` | Planned at Careful; no task starts until `requirement.plan.approved`   |
| `planned`              | Has tasks, and at least one is not final                               |
| `done`                 | Every task is `done`                                                   |
| `failed`               | A task failed, at once, also while others run. A retry ends it         |
| `replaced`             | A newer requirement replaced it (`req change`, then `req lock`). Final |
| `cancelled`            | The user cancelled it (`req cancel`). Final                            |
| `discarded`            | The user discarded the draft; it was never locked. Final               |

A requirement becomes `replaced` or `cancelled` only with no unfinished task left: its unfinished
tasks are discarded first, in the same transaction.

## Interfaces

`ProjectStateStore` is one service: `applyChange`, `transaction`, `claim`, `extendClaim`, `releaseTasksWithExpiredClaims`, `releaseTasksOfStoppedDaemon`, and
reads (`requirement(s)`, `messages`, `task(s)`, `readyTasks`, `openDiscussions`, `history`, `attemptHistorySince`,
`projectHistory` for the Activity screen: newest first, a page at a time). Errors:
`StateError`; `ChangeError` = `InvalidChange | CycleDetected | StateError`.

## Forgetting a project

`agent-os init` writes no file in the repo clone, only git refs under `refs/agent-os/`. The project record (ID, repo path, forge repo,
clone URL) is a row of `projects`. A command run in a repo finds its project by repo path, then by
the project ID in its git refs if the clone moved. `agent-os projects forget` calls
`ProjectRegistry.forget`: one transaction deletes the record and all rows of the project, history
included. `init --forge-repo <name>` brings the project back with a new ID.

## Product effects

| Area                          | Behaviour                                                             |
| ----------------------------- | --------------------------------------------------------------------- |
| Where people see tasks        | Agent OS CLI now, local GUI later. The forge shows code and PRs only. |
| Where people answer questions | `agent-os discuss`                                                    |
| Where people review results   | The PR in the forge                                                   |
| Offline use                   | Full, except opening PRs and seeing merges                            |
| The repo clone                | Holds nothing of Agent OS but git refs (`refs/agent-os/`)             |
| Other forges                  | A small adapter: repo, push, PRs                                      |
