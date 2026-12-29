# Requirements

A requirement is made in a chat with an agent, then locked. A locked requirement never changes: a
change is a new requirement. The daemon plans only locked requirements ([planning.md](planning.md)).

## What the user does

| Command                                 | RPC                                          | What happens                                                                              |
| --------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `agent-os req add "<idea>"`             | `requirement.add`, `requirement.chatTurn`    | Creates a `draft`, sends the idea as the first message, prints the agent's reply          |
| `agent-os req add "<idea>" --no-chat`   | `requirement.add`                            | Creates a `draft` only (for scripts)                                                      |
| `agent-os req chat <id> "<text>"`       | `requirement.chatTurn`                       | One turn. Prints the agent's reply. Resumes a draft at any time                           |
| `agent-os req log <id>`                 | `requirement.messages`                       | The chat so far                                                                           |
| `agent-os req lock <id>`                | `requirement.lock`                           | Locks the draft. Refused if no structured form is stored yet                              |
| `agent-os req list`                     | `requirement.list`                           | Table: number, status, name                                                               |
| `agent-os req show <id>`                | `requirement.get`                            | Status, progress, structured form, open questions, tasks with PR links                    |
| `agent-os req change <id> "<change>"`   | `requirement.change`, `requirement.chatTurn` | A new `draft` that replaces `<id>` when it is locked. First turn as `req add`             |
| `agent-os req cancel <id>`              | `requirement.cancel`                         | Discards the unfinished tasks; status `cancelled`                                         |
| (GUI only)                              | `requirement.rename`                         | Another name in lists and titles, at any status. Nothing else changes                     |
| (GUI only)                              | `requirement.changeModelChoice`              | The model for its chat, planning and tasks. The GUI sets it on a draft                    |
| (GUI only)                              | `requirement.changeEffortLimit`              | The highest reasoning effort for its chat, planning and tasks. The GUI sets it on a draft |
| (GUI only)                              | `requirement.add`, `requirement.change`      | With `effortLimit` or `modelChoice`: the new `draft` starts with them, in the same write  |
| (GUI only)                              | `requirement.discardDraft`                   | A `draft` becomes `discarded` and leaves the lists. Its chat is over                      |
| `agent-os discuss`                      | `discussion.list`                            | The open questions, with their requirement                                                |
| `agent-os discuss answer <id> "<text>"` | `discussion.answer`                          | Resolves the question; the requirement leaves `blocked`                                   |

`<id>` of a requirement is its number, such as `REQ-3` ([state.md](state.md#numbers)). The long ID works too.

Each command runs in the repo. The CLI finds the project with `project.list`: the project whose path
holds the working folder. None: "This folder is not in a project. Run: agent-os init". The local GUI
uses `project.list` too: it lists the projects and the user picks one. The CLI is not interactive:
each `req chat` is one turn.

The GUI has no draft without a chat: when the panel of a draft with no messages opens, the draft's
text goes to the agent as the first message. This is also true for a draft from `req add --no-chat`.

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
  CLI->>D: requirement.chatTurn project, requirement, text
  D->>F: RequirementRefinement.chat
  F->>S: requirement: draft? else RequirementLocked
  F->>S: apply requirement.message role user
  F->>A: Agents.default, else AgentNotFound
  F->>F: RequirementChatSessions.take: the session of the last reply, if there is one
  F->>R: open launch, cwd = repo, access read-only, resume that session (scope of this turn)
  alt the agent resumed the session
    F->>R: prompt: only the new message, outputSchema = RefinementTurn
  else new session (first turn, or the agent cannot resume)
    F->>R: prompt: instructions + all messages so far, outputSchema = RefinementTurn
  end
  R-->>F: Message chunks (the JSON answer as it is written)
  F-->>CLI: AgentWritingReply textSoFar (the reply field so far)
  R-->>F: TurnEnded.result JSON
  F->>F: decode RefinementTurn { reply, structured? }, else one repair prompt in the same session, then AgentProtocolError (no login: AgentAuthRequired)
  F->>S: transaction: requirement.message role agent; requirement.shaped if structured; save the session for the next turn
  F->>R: close the scope (agent stops)
  D-->>CLI: ChatTurnFinished turn (the last item)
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
  B -- no --> C[requirement.chatTurn: first turn]
  B -- yes --> L[draft, no messages]
  L --> C2[req chat id text]
  C --> D[draft: messages + latest structured form]
  C2 --> D
  D -- req chat --> C2
  D -- req lock, structured form stored --> K[locked: read-only, can be planned]
  D -- req lock, no structured form --> E[NotStructured: chat more]
  K -- user wants a change --> N[req change id: a new draft that replaces it]
```

Rules:

- One chat is one agent session. Each turn starts the agent, resumes the session of the last reply, and stops the agent at the end. The agent then gets only the new message, and does not read the code again.
- The stored messages stay the source of the chat. A new session gets all of them (replay). This happens when there is no session to resume: the first turn, after a turn that failed or was stopped, after a change of the default agent, when another message came while the agent wrote, or when the agent no longer has the session.
- `requirement_chat_sessions` holds the session ID, so a daemon restart loses nothing. A turn stores your message and takes the session out of the table in one transaction, so two turns never continue the same session, and no session misses a stored message. The conversation itself is in the agent's own files.
- Each turn returns `{ reply, structured? }` from one prompt. No extra agent call on lock. The reply is short, and `structured` comes only when the form is new or changed: the daemon keeps the last one.
- The store keeps the user's messages and the agent's final reply only. It keeps no reasoning and no tool steps.
- The form can have `smallWork` (a task title and at most 3 files) when the agent finds that the whole requirement is one small change. The requirement then becomes one task with no planning agent ([planning.md](planning.md#small-work-no-planning-agent)).
- `requirement.shaped` stores the latest structured form. It works on a `draft` only.
- Lock works only on a `draft` with a structured form. There is no unlock.
- Discard works only on a `draft` (else `RequirementLocked`). It is final. The rows stay in the database, as all history does. A discarded change leaves the older requirement as it was.
- The user can give a requirement a `name`. It is only a label for people (`requirementDisplayName`: the name, else the first text). Agents get the text and the structured form, never the name.
- `version` is always 1.

Domain: `StructuredRequirement`, `RequirementMessage` (`requirement`, `seq`, `role`, `text`, `at`),
`RefinementTurn`. Errors: `RequirementLocked` (not a draft: locked or discarded), `NotStructured` (lock without a
structured form), `RequirementNotFound`.

## Change a requirement

A locked requirement never changes. A change is a new requirement that replaces the old one
(`ChangeManager`, `planning/`).

```mermaid
sequenceDiagram
  actor U as User
  participant D as Daemon RPC
  participant CM as ChangeManager
  participant RR as RequirementRefinement
  participant S as ProjectStateStore
  participant P as Planning
  U->>D: req change req_old "Allow passwords too": requirement.change
  D->>CM: startChange: req_old locked, waiting_for_approval, planned, failed or blocked? else RequirementCannotBeReplaced
  CM->>S: apply requirement.created {replaces: req_old} (draft)
  U->>D: requirement.chatTurn (each turn has req_old's text and structured form)
  U->>D: req lock req_new: requirement.lock
  D->>RR: lock
  RR->>S: transaction: requirement.locked req_new
  RR->>CM: discardWorkOfReplacedRequirement: still replaceable? else nothing is locked
  CM->>S: task.discarded for each unfinished task of req_old, then requirement.replaced
  U->>D: req plan req_new
  D->>P: plan: the planner gets req_old, its done tasks, and the contracts to provide again (V8)
```

Rules:

- The old work runs on until the change is locked. Lock stops it: `done` and `failed` tasks stay; the rest are discarded.
- A running agent of a discarded task stops at its next heartbeat (`ClaimLost`). Its branch stays.
- The PullRequestSync closes the open PR of a discarded task with a comment, applies `pr.closed`, and deletes the local branch. The forge branch stays ([review.md](review.md)).
- A task of another requirement that waited for a discarded or failed task keeps waiting. The new plan must provide the contract again (V8, [planning.md](planning.md)); the task then waits for the new provider. A change of a change that was never planned still owes the work of the oldest form.
- `req cancel` is refused (`RequirementHasDependents`) while such a task waits for the requirement or for an older form it replaced.
- Only a `locked`, `waiting_for_approval`, `planned`, `failed` or `blocked` requirement can be replaced or cancelled (`RequirementCannotBeReplaced`). A draft: chat more. A done one: add a new requirement. Cancel or change is how the user turns down a plan that waits for approval (Careful).

## Show a requirement

`requirement.get` returns one `RequirementDetail` (a domain schema): the requirement, its
`structured` form, the open discussions, and its tasks (current version, not discarded) with PR
links. Progress is done tasks of total tasks.

## Questions (discussions)

`discuss` lists the open questions of the project. `discuss answer` stores the answer, applies
`discussion.resolved`, and the requirement leaves `blocked` when no other question is open. Nothing
opens a discussion today: the code stays until a use case needs questions. Task runs may be the first.
