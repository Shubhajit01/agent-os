# Slice 5b: requirement refinement

A new requirement is made in a chat with an agent, then locked.

Status: done (PR 64 and the Live Layer, handlers and CLI commits, merged 2026-12-16). Next: slice 6 plans only `locked` requirements.

## Owner rules (2026-12-16)

1. The user sees the list of requirements.
2. A **locked** requirement cannot be edited. A change is a **new** requirement (later: clean up
   and adjust the task DAG).
3. A **draft** requirement is in refinement. The user can resume the refinement at any time.
4. A new requirement is made in a chat with an agent. The agent converts it into a structured
   requirement.
5. `discuss` is deferred: it is not part of refinement.
6. No interactive CLI now. `--no-chat` stays for scripts.
7. Store the structured requirement during the chat. How to show it: later.

## Roadmap change

| Before                                                  | After                                                                                      |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Slice 5 part 5: compile job (`RequirementCompiler`)     | **Slice 5b: requirement refinement** (this plan). `RequirementCompiler` is removed         |
| Compile opens `discuss` questions (status `blocked`)    | Nothing opens a discussion. The `discuss` code stays as it is until a later slice needs it |
| Slice 8: `req edit`, `requirement.revised`, new version | No edit. A change is a new requirement. Slice 8 becomes "clean up and adjust the DAG"      |
| Slice 6 plans `compiled` requirements                   | Slice 6 plans `locked` requirements                                                        |

Order: PR 63 (agent drivers: `access`, `outputSchema`, `result`) -> slice 5b -> slice 6.

## Requirement status

| Status    | When                                                           | Can change |
| --------- | -------------------------------------------------------------- | ---------- |
| `draft`   | Created; refinement in progress (chat, structured form stored) | Yes (chat) |
| `locked`  | The user locked it. The structured form is fixed               | No         |
| `planned` | Has tasks (slice 6), at least one not final                    | No         |
| `done`    | Every task is `done`                                           | No         |
| `failed`  | A task failed                                                  | No         |

`compiled` is removed (it becomes `locked`). `blocked` stays in the schema, but nothing sets it
now (discuss is deferred).

## What the user does (CLI, not interactive)

| Command                               | RPC                                   | What happens                                                                     |
| ------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `agent-os req add "<idea>"`           | `requirement.add`, `requirement.chat` | Creates a `draft`, sends the idea as the first message, prints the agent's reply |
| `agent-os req add "<idea>" --no-chat` | `requirement.add`                     | Creates a `draft` only (scripts)                                                 |
| `agent-os req chat <id> "<text>"`     | `requirement.chat`                    | One turn. Prints the agent's reply. Resumes a draft at any time                  |
| `agent-os req log <id>`               | `requirement.messages`                | The chat so far                                                                  |
| `agent-os req lock <id>`              | `requirement.lock`                    | Locks the draft. Refused if no structured form is stored yet                     |
| `agent-os req list`, `req show <id>`  | as today                              | `show` also has the structured form, when stored                                 |

The GUI uses the same RPCs: the list, then open a draft (messages + chat box) or a locked one
(read-only).

## Flow

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as CLI or GUI
  participant D as Daemon RPC
  participant F as RequirementRefinement
  participant A as Agents
  participant R as AgentRuntime
  participant S as ProjectStateStore
  U->>CLI: req add "Add login with email"
  CLI->>D: requirement.add project, text
  D->>S: apply requirement.created (status draft)
  CLI->>D: requirement.chat project, requirement, text
  D->>F: RequirementRefinement.chat
  F->>S: requirement: draft? else RequirementLocked
  F->>S: apply requirement.message role user
  F->>A: Agents.default, else AgentNotFound
  F->>R: open launch, cwd = repo, access read-only (scope of this turn)
  F->>R: prompt: our instructions + all messages so far, outputSchema = RefinementTurn
  R-->>F: TurnEnded.result JSON
  F->>F: decode RefinementTurn { reply, structured? }, else AgentProtocolError
  F->>S: transaction: requirement.message role agent; requirement.shaped if structured
  F->>R: close the scope (agent stops)
  D-->>CLI: RefinementTurn
  CLI-->>U: the agent's reply (and "structured form stored")
  Note over U,CLI: later, any time: req chat id "..." (same steps, resumes from the stored messages)
  U->>CLI: req lock req_...
  CLI->>D: requirement.lock
  D->>F: RequirementRefinement.lock
  F->>S: apply requirement.locked (draft with a structured form, else NotStructured)
  D-->>CLI: Requirement, status locked
```

```mermaid
flowchart TD
  A[req add idea] --> B{--no-chat?}
  B -- no --> C[requirement.chat: first turn]
  B -- yes --> L[draft, no messages]
  L --> C2[req chat id text]
  C --> D[draft: messages + latest structured form]
  C2 --> D
  D -- req chat --> C2
  D -- req lock, structured form stored --> K[locked: read-only, slice 6 plans it]
  D -- req lock, no structured form --> E[NotStructured: chat more]
  K -- user wants a change --> N[req add a new requirement]
```

Each turn opens a new agent session and closes it at the end. The stored messages give the agent
the context (replay). No daemon memory, no idle timer, nothing lost on a daemon restart. Native
resume (ACP `session/load`, SDK resume) and a session cache come only on demand, when the replay
is too slow or too costly.

## Interface changes

Schema is the single source of truth; every TS type is derived from a Schema.

### Domain

| Item                    | Change                                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `StructuredRequirement` | Renamed from `CompiledRequirement`; `requirementId` and `version` removed (the row holds them)                                                                                              |
| `Requirement`           | `compiled?` becomes `structured?`; status: `compiled` out, `locked` in                                                                                                                      |
| `RequirementMessage`    | New: `requirement`, `seq`, `role` (`user` or `agent`), `text`, `at`                                                                                                                         |
| `RefinementTurn`        | New: `reply` (text) and `structured?`. The `outputSchema` of each turn and the RPC answer                                                                                                   |
| Changes                 | New `requirement.message`, `requirement.shaped` (draft only; latest wins), `requirement.locked` (draft with a structured form only). Removed: `requirement.compiled`, `requirement.revised` |

### Store (`ProjectStateStore`)

New read `messages(project, requirement)`. New table `requirement_messages` in migration
`5_requirement_refinement` (also renames `requirements.compiled` to `structured`). `apply`
refuses `message`, `shaped` and `locked` on a requirement that is not `draft`.

### Services

| Service                 | Change                                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `Requirements`          | No change (`add`, `list`, `get`). `get` shows `structured` when stored                                                 |
| `RequirementRefinement` | New use case: `chat(project, id, text) -> RefinementTurn`, `messages(project, id)`, `lock(project, id) -> Requirement` |
| `RequirementCompiler`   | Removed (only an interface today)                                                                                      |
| `Discussions`           | No change; deferred                                                                                                    |
| `AgentRuntime`          | No change. Uses `open` with `read-only`, `prompt(text, { outputSchema })`, `TurnEnded.result` (PR 63)                  |

New errors: `RequirementLocked` (not a draft), `NotStructured` (lock without a structured form).

### Protocol (`RequirementRpcs`)

New: `requirement.chat`, `requirement.messages`, `requirement.lock`. Each has `ApiError`. Not a
stream now: the turn answer comes at the end. A stream of `AgentUpdate` (to show tool calls) can
come with the GUI.

## Decisions for the owner

| #   | Question                                   | Recommended                                                                                                            |
| --- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | Agent session per turn or kept open?       | Per turn, with replay of the stored messages. Simple and safe on restart. Cache on demand                              |
| 2   | When is the structured form made?          | In every turn: one prompt returns `{ reply, structured? }`. No extra agent call on lock                                |
| 3   | What is stored of an agent turn?           | Confirmed by the owner (2026-12-16): the user's messages and the agent's final reply only. No reasoning, no tool steps |
| 4   | Requirement `version` (no revise any more) | Keep the column, always 1, for now. Remove it in a later cleanup with the tasks columns                                |
| 5   | `discuss` code (service, RPCs, CLI)        | Keep it as it is. Nothing opens a discussion now. Decide in the slice that needs questions again                       |
| 6   | Lock rules                                 | Only a `draft` with a structured form. No unlock                                                                       |

## PRs (each on its own branch from `main`)

1. This PR: interfaces and the Store. Domain (`StructuredRequirement`, `RequirementMessage`,
   `RefinementTurn`, status `locked`, the new changes and errors), `RequirementRefinement`,
   `RequirementRefinementRpcs` (in `DaemonRpcs`, not served yet), `RequirementCompiler` removed,
   `ProjectStateStore.messages`, migration `5_requirement_refinement` and the new changes in
   `ProjectStateStoreSqlite` (the domain change needs them to compile), docs.
2. `RequirementRefinementLive` with a fake `AgentRuntime` in tests.
3. Handlers, serve `RequirementRefinementRpcs`, `DaemonClient` calls, e2e test.
4. CLI: `req add` (first turn; `--no-chat`), `req chat`, `req log`, `req lock`.

Later: slice 6 plans only `locked` requirements (`task.planned` then checks it). Slice 8 turns
`task.discarded` into the cleanup of a replaced requirement (no versions).
