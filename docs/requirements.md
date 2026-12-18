# Requirements

A requirement is made in a chat with an agent, then locked. A locked requirement never changes: a
change is a new requirement. The daemon plans only locked requirements ([planning.md](planning.md)).

## What the user does

| Command                                 | RPC                                   | What happens                                                                     |
| --------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `agent-os req add "<idea>"`             | `requirement.add`, `requirement.chat` | Creates a `draft`, sends the idea as the first message, prints the agent's reply |
| `agent-os req add "<idea>" --no-chat`   | `requirement.add`                     | Creates a `draft` only (for scripts)                                             |
| `agent-os req chat <id> "<text>"`       | `requirement.chat`                    | One turn. Prints the agent's reply. Resumes a draft at any time                  |
| `agent-os req log <id>`                 | `requirement.messages`                | The chat so far                                                                  |
| `agent-os req lock <id>`                | `requirement.lock`                    | Locks the draft. Refused if no structured form is stored yet                     |
| `agent-os req list`                     | `requirement.list`                    | Table: ID, status, version, text                                                 |
| `agent-os req show <id>`                | `requirement.get`                     | Status, progress, structured form, open questions, tasks with PR links           |
| `agent-os discuss`                      | `discussion.list`                     | The open questions, with their requirement                                       |
| `agent-os discuss answer <id> "<text>"` | `discussion.answer`                   | Resolves the question; the requirement leaves `blocked`                          |

Each command runs in the repo. The CLI finds the project with `project.list`: the project whose path
holds the working folder. None: "This folder is not in a project. Run: agent-os init". The local GUI
uses `project.list` too: it lists the projects and the user picks one. The CLI is not interactive:
each `req chat` is one turn.

## Status

See the table in [state.md](state.md). A `draft` can change; every other status cannot. A `locked`
requirement has a fixed structured form. `blocked` is in the schema, but nothing opens a discussion
now, so nothing sets it.

## Refinement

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
  F->>R: prompt: instructions + all messages so far, outputSchema = RefinementTurn
  R-->>F: TurnEnded.result JSON
  F->>F: decode RefinementTurn { reply, structured? }, else AgentProtocolError
  F->>S: transaction: requirement.message role agent; requirement.shaped if structured
  F->>R: close the scope (agent stops)
  D-->>CLI: RefinementTurn
  CLI-->>U: the agent's reply (and "structured form stored")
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
  D -- req lock, structured form stored --> K[locked: read-only, can be planned]
  D -- req lock, no structured form --> E[NotStructured: chat more]
  K -- user wants a change --> N[req add a new requirement]
```

Rules:

- Each turn opens a new agent session and closes it at the end. The stored messages give the agent its context (replay). The daemon holds no session in memory, so a restart loses nothing.
- Each turn returns `{ reply, structured? }` from one prompt. No extra agent call on lock.
- The store keeps the user's messages and the agent's final reply only. It keeps no reasoning and no tool steps.
- `requirement.shaped` stores the latest structured form. It works on a `draft` only.
- Lock works only on a `draft` with a structured form. There is no unlock.
- `version` is always 1.

Domain: `StructuredRequirement`, `RequirementMessage` (`requirement`, `seq`, `role`, `text`, `at`),
`RefinementTurn`. Errors: `RequirementLocked` (not a draft), `NotStructured` (lock without a
structured form), `RequirementNotFound`.

## Show a requirement

`requirement.get` returns one `RequirementDetail` (a domain schema): the requirement, its
`structured` form, the open discussions, and its tasks (current version, not discarded) with PR
links. Progress is done tasks of total tasks.

## Questions (discussions)

`discuss` lists the open questions of the project. `discuss answer` stores the answer, applies
`discussion.resolved`, and the requirement leaves `blocked` when no other question is open. Nothing
opens a discussion today: the code stays until a use case needs questions. Task runs may be the first.
