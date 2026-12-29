# Permissions

What agents may do in a project. Agent OS answers each tool call that an agent asks for, in code.
In chat and planning the agent has no tools that change files, or asks before each change. In a task, Claude Code and Codex now run in
their own Auto mode: they decide on most calls and do not ask ([agents.md](agents.md)). `PermissionRpcs` reads and changes it; the project's Permissions tab in the GUI shows
each project's level and rules, and the tool calls that wait. A change of a rule or a level
publishes `PermissionSettingsChanged` on `daemon.watch`.

## Autonomy level

One level for each project (`AutonomyLevel`, the `project_autonomy` table). `Balanced` when the
user has not picked one.

| Level      | What changes                                                                    |
| ---------- | ------------------------------------------------------------------------------- |
| `Careful`  | The user approves each plan, and merges each PR in the forge.                   |
| `Balanced` | Locking a requirement is the user's approval. A PR merges when the checks pass. |
| `HandsOff` | As `Balanced`, and network access (`fetch`) needs no question.                  |

Plan approval: at `Careful`, a new plan makes the requirement `waiting_for_approval`
(`requirement.plan.approval.asked`, in the plan's transaction). No task of it is ready until the
user approves (`requirement.approvePlan`, the "Approve plan" button in the requirement panel). To
turn a plan down, the user cancels or changes the requirement. Details: [planning.md](planning.md).

Who merges: `Careful` always means the user (as `review.merge` `manual`, for that project only).
`Balanced` and `HandsOff` follow the device setting `review.merge`
(`PullRequestSyncLive.mergeModeOfProject`).

## How a tool call is answered

`decideToolCall` (`domain/Permission.ts`) is the one rule. Its input is the session's access, the
project's level, the rules, the task of the attempt, and the `RequestedToolCall` (ACP tool kind,
title, and subject: the command, URL or path).

```mermaid
flowchart TD
  C[tool call] --> RO{read-only session?}
  RO -- yes --> R1[read, search, think: Allowed. Else Denied]
  RO -- no --> RU{a rule the user gave matches?}
  RU -- deny --> D[Denied]
  RU -- allow --> A[Allowed]
  RU -- none --> W{read, or work in the worktree?}
  W -- yes --> A
  W -- no --> H{HandsOff and fetch?}
  H -- yes --> A
  H -- no --> ASK[AskTheUser: the agent waits]
```

- Chat and planning (`read-only`) never ask the user.
- A call to a tool of Agent OS ([agents.md](agents.md)) skips these rules, also in `read-only`: the
  tool decides itself what it refuses.
- A deny rule wins over an allow rule.
- Work in the worktree: `edit`, `delete`, `move`, `execute`.
- A session with no answerer uses `answerFromAccessAlone`: no rules, the default level, and
  `Denied` for `AskTheUser`. Chat and planning open their sessions with no answerer. Each task
  attempt gets one from `Permissions.answererForAttempt` (`TaskRunnerLive`).

## Waiting requests

The task runner gives each attempt the answerer from `Permissions.answererForAttempt` for
`AgentRuntime.open`. A tool call that waits becomes a `PermissionRequest` in daemon memory. The
GUI shows it under "Agents wait for your answer", on Home and on the project's Permissions tab:

```mermaid
sequenceDiagram
  participant A as agent (task attempt)
  participant R as AgentRuntimeAcp
  participant P as Permissions
  participant T as GUI tab
  A->>R: session/request_permission (fetch npmjs.org)
  R->>P: answerToolCall
  P->>P: decideToolCall: AskTheUser
  P-->>T: PermissionRequestsChanged (daemon.watch)
  T->>P: permission.answer AllowAlways
  P->>P: save rule (WholeProject)
  P->>R: Allowed
  R->>A: allow_once
```

- The answer to the agent is always `allow_once` or `reject_once`, never an `*_always` option:
  the rules stay with Agent OS.
- The agent waits as long as the user takes.
- When the attempt stops (it ends, is paused, or the daemon stops), its waiting requests end with
  `Denied`. A late `permission.answer` gets `PermissionRequestNotWaiting`.
- Each change of the waiting requests sends `PermissionRequestsChanged` on `daemon.watch`. A
  waiting request blocks work.

## Answers and rules

| Answer         | To the agent | Rule saved (`permission_rules`)            |
| -------------- | ------------ | ------------------------------------------ |
| `AllowOnce`    | allowed      | none                                       |
| `AllowForTask` | allowed      | allow, scope `OneTask` (this task's tries) |
| `AllowAlways`  | allowed      | allow, scope `WholeProject`                |
| `DenyOnce`     | denied       | none                                       |
| `DenyAlways`   | denied       | deny, scope `WholeProject`                 |

A saved rule matches the same tool kind and the exact subject; a `*` in the subject matches any
text. `permission.revoke` removes a rule. Rules and the level go with their project:
`agent-os projects forget` deletes them.

## RPCs

`PermissionRpcs`: `permission.overview` (level, waiting requests, rules), `permission.answer`,
`permission.revoke`, `permission.setAutonomy`.

Code: `domain/Permission.ts`, `daemon/src/permission/` (`Permissions`, `PermissionsSqlite`,
`PermissionHandlers`), `agent/live/AgentRuntimeAcp.ts`,
`execution/live/TaskRunnerLive.ts`, `execution/live/PullRequestSyncLive.ts`, GUI
`features/permissions/`.
