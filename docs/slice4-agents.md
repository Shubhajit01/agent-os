# Slice 4: agents

> Changed after slice 4: one interface with a driver per launch kind (ACP or the vendor SDK),
> `access` in place of `PermissionPolicy`, and a `launch` column. See
> [agent-drivers.md](agent-drivers.md).

Status: done (PRs 58-62, merged 2026-12-16). The SDK drivers in [agent-drivers.md](agent-drivers.md) are not built yet.

The plan in [daemon-plan.md](daemon-plan.md) is a guide, not a spec. This file can change it.
What the user can do at the end of the slice stays the same: journey step 5,
`agent-os agent add claude` with an ACP handshake. The compile step of slice 5
(now the refinement chat, slice 5b) and task runs (slice 6) use `AgentRuntime` from this slice.

## What the user does

| Command                                     | RPC             | What happens                                                       |
| ------------------------------------------- | --------------- | ------------------------------------------------------------------ |
| `agent-os agent add claude`                 | `agent.add`     | Starts `claude-agent-acp`, ACP `initialize`, saves the agent       |
| `agent-os agent add codex`                  | `agent.add`     | Same with `codex-acp`                                              |
| `agent-os agent add <name> --command <cmd>` | `agent.add`     | Any ACP adapter; arguments after `--`                              |
| `agent-os agent list`                       | `agent.list`    | Table: name, default, command, adapter version                     |
| `agent-os agent remove <name>`              | `agent.remove`  | Deletes the row; the oldest agent left becomes the default, if any |
| `agent-os doctor`                           | `daemon.doctor` | No change: it already looks for `claude-agent-acp` and `codex-acp` |

The user installs the adapter (`npm i -g @agentclientprotocol/claude-agent-acp`) and logs in
with the agent's own tool. Agent OS does not install adapters and never holds the agent's
login or API key. When the adapter is missing, the CLI prints the install command.

Agents are device data (no project): the same agents serve every project on the device.

## Where data lives

| Data                    | Place                                               | Written by     |
| ----------------------- | --------------------------------------------------- | -------------- |
| Agent rows              | `agents` table of `~/.agent-os/agent-os.sqlite`     | `AgentsSqlite` |
| Agent login, API keys   | The agent's own place (such as `~/.claude`), not us | The agent      |
| Run logs and ACP traces | `~/.agent-os/runs/<project>/` (slice 6)             | `RunLog`       |

Nothing is written in the repo clone. The `agents` table comes in a new migration
(`3_agents`): `id`, `name` (unique), `command`, `args` (JSON), `protocol_version`,
`adapter_name`, `adapter_version`, `added_at`, `is_default`. The row schema is the domain
`Agent` (one source of truth, as in `rows.ts`).

## Services

| Service        | Calls                                                                              | Live Layer (after approval)                                         |
| -------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `Agents`       | `add`, `list`, `get`, `default`, `remove`                                          | `AgentsSqlite`: `agents` table, `AgentRuntime`, `IdGenerator`       |
| `AgentRuntime` | `handshake(launch)`, `open({ launch, cwd, permissions })` -> `AgentSession.prompt` | `AgentRuntimeAcp`: `@agentclientprotocol/sdk` 2.x, ACP 1 over stdio |
| `RunLog`       | `write`, `follow`                                                                  | Slice 6                                                             |

Domain (`packages/domain/src/Agent.ts`): `AgentName`, `AgentLaunch`, `AGENT_PRESETS`,
`AgentHandshake`, `Agent`, `StopReason`, `AgentUpdate` (tagged union; the last update of a turn
is `TurnEnded`). Protocol: `AgentRpcs` uses `Agent` (no second `AgentSummary` type), every RPC
has `ApiError`, new `agent.remove`.

Errors (`agent/Errors.ts`): `AgentNotFound`, `AgentAlreadyExists` (new), `AgentStartError`
(with the npm package to install for a preset), `AgentProtocolError`, `AgentAuthRequired`
(new: ACP `auth_required`; the CLI says to log in with the agent's tool). The RPC edge maps
each to `ApiError` with `code` = the tag, as for the forge.

### ACP rules for `AgentRuntimeAcp`

- The adapter is a child process (Effect `ChildProcessSpawner`), ndjson over stdio, through
  the SDK's `ndJsonStream` and client app. The SDK stays behind the `AgentRuntime` interface.
- Agent OS speaks ACP 1 (`PROTOCOL_VERSION`). Another version in the answer:
  `AgentProtocolError`.
- No client capabilities (`fs`, `terminal`): the agent reads and writes files itself in `cwd`.
  Each tool call it wants to run is checked against the session's `access`; the adapter answers
  with the agent's `allow_once` or `reject_once` option. Never `allow_always`.
- The child gets the daemon's environment (the agent finds the user's login) and nothing from
  the `SecretStore`. Stderr goes to `daemon.log`; its last lines go into `AgentStartError`.
- Time limits: 30 s for `initialize` (a first `npx` run is slow), 30 s for `session/new`. No
  limit on a prompt turn here: the caller (compile job, task run) sets it.
- Closing the scope of `open` sends `session/cancel` if a turn runs, then stops the process.

## Flows

### 4a. Add an agent

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant A as Agents
  participant R as AgentRuntime
  participant P as claude-agent-acp
  participant S as agent-os.sqlite
  U->>CLI: agent-os agent add claude
  CLI->>D: agent.add name claude
  D->>A: Agents.add
  A->>S: name taken?
  alt taken
    A-->>D: AgentAlreadyExists
  end
  A->>A: no launch: AGENT_PRESETS.claude, else AgentStartError
  A->>R: AgentRuntime.handshake claude-agent-acp
  R->>P: spawn, ACP initialize protocolVersion 1, no client capabilities
  alt not on PATH, exits, or 30 s pass
    R-->>A: AgentStartError with install package
  end
  P-->>R: protocolVersion 1, agentInfo name and version
  R->>P: stop the process
  A->>S: IdGenerator.make agent, insert row, isDefault when it is the first
  A-->>D: Agent
  D-->>CLI: Agent
  CLI-->>U: Added claude (claude-agent-acp 0.118.0, ACP 1), default agent
```

### 4b. List and remove agents

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant A as Agents
  participant S as agent-os.sqlite
  U->>CLI: agent-os agent list
  CLI->>D: agent.list
  D->>A: Agents.list
  A->>S: select agents, oldest first
  D-->>CLI: Agent rows
  CLI-->>U: name, default, command, adapter version
  U->>CLI: agent-os agent remove codex
  CLI->>D: agent.remove name codex
  D->>A: Agents.remove
  A->>S: one transaction: delete row; if it was the default, the oldest left becomes default
  alt no such agent
    A-->>D: AgentNotFound
  end
  CLI-->>U: Removed codex
```

### 4c. Use an agent (compile step in slice 5, task runs in slice 6)

```mermaid
sequenceDiagram
  participant J as Compile job or TaskRunner
  participant A as Agents
  participant R as AgentRuntime
  participant P as ACP adapter
  J->>A: Agents.default
  alt no agent
    A-->>J: AgentNotFound: the user runs agent-os agent add claude
  end
  J->>R: AgentRuntime.open launch, cwd, permissions (in a scope)
  R->>P: spawn, initialize, session/new cwd
  alt not logged in
    P-->>R: auth_required
    R-->>J: AgentAuthRequired
  end
  J->>R: session.prompt text
  loop each session/update
    P-->>R: agent_message_chunk, tool_call, plan, ...
    R-->>J: AgentUpdate
    opt session/request_permission
      P->>R: tool kind, title
      R->>J: PermissionPolicy
      J-->>R: allow or deny
      R-->>P: allow_once or reject_once
    end
  end
  P-->>R: prompt answer with stopReason
  R-->>J: TurnEnded stopReason
  J->>R: close the scope: cancel if a turn runs, stop the process
```

## PRs after approval

Each PR is on its own branch from `main` and depends on no other open PR.

1. `AgentRuntimeAcp` + a scripted fake ACP agent (fixture, written with the SDK's agent app)
   for its tests. Adds `@agentclientprotocol/sdk`.
2. `AgentsSqlite` + migration `3_agents`, tested with a fake `AgentRuntime`.
3. After 1 and 2: handlers for `agent.*`, served in `DaemonServerUnixSocket`, Layers in
   `PlatformLive`, `DaemonClient` calls, CLI `agent add`, `agent list`, `agent remove` with
   next-step text per error.

Then slice 5b: requirement refinement over `AgentRuntime` ([requirement-refinement.md](requirement-refinement.md)).

## Decisions (made by Claude while the owner was away; owner can change them)

1. Default agent: the first agent added; when it is removed, the oldest one left. No
   `agent default` command yet (add it when a second agent is common).
2. Handshake is `initialize` only. A missing login shows at first use as `AgentAuthRequired`,
   because `session/new` needs a folder and Agent OS writes nothing in a clone.
3. `agent.remove` is new: without it the only fix for a wrong agent is to edit the database.
4. Agent OS does not install adapters (no `npx` on the user's behalf): it prints the command.
