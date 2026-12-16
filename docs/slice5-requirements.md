# Slice 5: requirements and questions

Status: interfaces for owner review (2026-12-16). Decisions 1-5 confirmed by the owner
(2026-12-16). No live Layer yet.

The plan in [daemon-plan.md](daemon-plan.md) is a guide, not a spec (owner, 2026-12-16). This
file can change it. What the user can do at the end of the slice stays the same: journey steps
6 and 7.

## What the user does

| Command                                 | What happens                                             |
| --------------------------------------- | -------------------------------------------------------- |
| `agent-os req add "<text>"`             | Records a requirement (status `draft`) and prints its ID |
| `agent-os req list`                     | Table: ID, status, version, text                         |
| `agent-os req show <id>`                | Status, progress, open questions, tasks with PR links    |
| `agent-os discuss`                      | The open questions, with their requirement               |
| `agent-os discuss answer <id> "<text>"` | Resolves the question; the requirement leaves `blocked`  |

Each command runs in the repo. The CLI finds the project with `project.list`: the project whose
path holds the working folder. None: "This folder is not in a project. Run: agent-os init". No
new RPC. The local GUI needs `project.list` too: it lists the projects and the user picks one.

`req edit` (journey step 10) is slice 8, with `ChangeManager`.

## Services

| Service               | Calls                                                              | Change in this PR                        |
| --------------------- | ------------------------------------------------------------------ | ---------------------------------------- |
| `Requirements`        | `add`, `list`, `get` (use case)                                    | `revise` out (slice 8); `get` in; errors |
| `Discussions`         | `listOpen`, `answer` (use case)                                    | `open` out: only the compile step opens  |
| `RequirementCompiler` | `compile` (port, through the agent)                                | None. Used in part 5                     |
| `ProjectStateStore`   | `apply`, `requirements`, `requirement`, `tasks`, `openDiscussions` | None                                     |

Domain: `DiscussionAnswer` (non-empty text), `RequirementDetail`, requirement status `failed`
(below).
Protocol: `RequirementRpcs` without `requirement.revise` and without `issue` (no forge issues);
every RPC has `ApiError`. `RequirementDetail` is one schema in the domain (its `tasks` are `Task`
rows with the PR link); the daemon and the protocol both use it, with no second type.

## Requirement status

The Store derives it each time a change touches the requirement (`refreshRequirement`).

| Status     | When                                                                 |
| ---------- | -------------------------------------------------------------------- |
| `draft`    | Created, not compiled yet                                            |
| `blocked`  | A discussion about it is open                                        |
| `compiled` | Has a hidden schema for its current version, no tasks yet            |
| `planned`  | Has tasks, and at least one is not final                             |
| `done`     | Every task of the current version is `done`                          |
| `failed`   | A task of the current version failed (new; open point from PR 44)    |

A failed task fails its requirement at once, also while other tasks still run (owner,
2026-12-16), so `req list` shows that it needs a person. Only an open discussion (`blocked`)
comes first. The other tasks are not stopped. The fix is `req edit` (slice 8): a new version
gets a new plan. A task retry command can come later.

## Flows

### 5a. Add a requirement

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant R as Requirements
  participant S as Services
  U->>CLI: agent-os req add "Add login with email"
  CLI->>D: project.list, pick the project that holds the working folder
  CLI->>D: requirement.add project, text
  D->>R: Requirements.add
  R->>S: Projects.get, else ProjectNotFound
  R->>S: IdGenerator.make requirement
  R->>S: ProjectStateStore.apply requirement.created
  D-->>CLI: Requirement, version 1, status draft
  CLI-->>U: Added req_... (draft)
```

### 5b. List and show

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant R as Requirements
  participant S as ProjectStateStore
  U->>CLI: agent-os req list
  CLI->>D: requirement.list project
  D->>R: Requirements.list
  R->>S: requirements
  CLI-->>U: table: id, status, version, text
  U->>CLI: agent-os req show req_...
  CLI->>D: requirement.get project, requirement
  D->>R: Requirements.get
  R->>S: requirement, else RequirementNotFound
  R->>S: openDiscussions, tasks: keep this requirement, current version, not discarded
  D-->>CLI: RequirementDetail
  CLI-->>U: status, done of total, open questions, tasks with PR links
```

### 5c. Answer a question

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant Q as Discussions
  participant S as ProjectStateStore
  U->>CLI: agent-os discuss
  CLI->>D: discussion.list project
  D->>Q: Discussions.listOpen
  Q->>S: openDiscussions
  CLI-->>U: id, requirement, question
  U->>CLI: agent-os discuss answer dsc_... "Use magic links"
  CLI->>D: discussion.answer project, discussion, answer
  D->>Q: Discussions.answer
  Q->>S: openDiscussions, else DiscussionNotFound
  Q->>S: apply discussion.resolved
  Note over S: requirement leaves blocked when no other question is open
  D-->>CLI: Discussion, status resolved
  CLI-->>U: Answered. Compile runs again (part 5).
```

### 5d. Compile (part 5, needs an agent)

```mermaid
sequenceDiagram
  participant BG as Compile job
  participant S as ProjectStateStore
  participant C as RequirementCompiler
  BG->>S: requirements with status draft
  BG->>C: compile requirement, with the answers of its resolved questions
  alt Ambiguous
    BG->>S: apply discussion.opened per question (status blocked)
  else Compiled
    BG->>S: apply requirement.compiled (status compiled; slice 6 plans)
  end
```

The job runs after `req add`, after an answer, and at daemon start (a crash leaves `draft`
rows, and the job finds them again). It writes only through `apply`.

## Decisions (confirmed by the owner, 2026-12-16)

| #   | Question                                     | Recommended                                                               |
| --- | -------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | A failed task and its requirement            | `failed` at once when one task fails; fix with `req edit`                 |
| 2   | `req edit` in slice 5                        | No: slice 8 (`ChangeManager`), as in the journey                          |
| 3   | Compile without an agent (slice 4 not built) | Parts 1-4 now; part 5 after slice 4. Until then requirements stay `draft` |
| 4   | How the CLI finds the project                | `project.list` and the working folder; the GUI uses `project.list` too    |
| 5   | Who opens a discussion                       | Only the compile step. People answer; they do not open one                |

## PRs after approval (one step per PR)

1. This PR: interfaces, protocol, domain, this file.
2. `RequirementsLive`, `DiscussionsLive` (fake-free: real `ProjectStateStoreSqlite` on an
   in-memory database in tests), and `failed` in `refreshRequirement`.
3. RPC handlers; `RequirementRpcs` joins `DaemonServedRpcs`.
4. CLI: `req add`, `req list`, `req show`, `discuss`, `discuss answer`.
5. After slice 4: the compile job on `RequirementCompiler` (fake first, then the agent).
