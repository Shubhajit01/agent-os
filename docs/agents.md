# Agents

Agent OS has one interface to coding agents: `AgentRuntime` (daemon, `agent/`). Every use case
calls only this interface. Behind it, one driver serves each way to reach an agent. Today the only
driver is `AgentRuntimeAcp`, for agents that speak ACP. Drivers for the vendor SDKs are planned:
[plans/agent-sdk-drivers.md](plans/agent-sdk-drivers.md).

## What the user does

| Command                                         | RPC                         | What happens                                                                               |
| ----------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------ |
| `agent-os agent add claude`                     | `agent.add`                 | Starts `claude-agent-acp`, ACP `initialize`, saves the agent                               |
| `agent-os agent add codex`                      | `agent.add`                 | Same with `codex-acp`                                                                      |
| `agent-os agent add claude --install-adapter`   | `agent.add`                 | Installs a missing adapter in `<home>/tools` first (see below)                             |
| `agent-os agent add <name> --command <cmd>`     | `agent.add`                 | Any ACP adapter; arguments after `--`                                                      |
| `agent-os agent list`                           | `agent.list`                | Table: name, default, launch, adapter version                                              |
| `agent-os agent remove <name>`                  | `agent.remove`              | Deletes the row; the oldest agent left becomes the default, if any                         |
| `agent-os doctor`                               | `daemon.doctor`             | Looks for `claude-agent-acp` and `codex-acp`                                               |
| Settings page: "Model"                          | `agent.modelOffer`          | Starts the agent, opens a session in `<home>` with no prompt, gives its models and efforts |
| Settings page: "Highest reasoning effort"       | `agent.changeModelSettings` | Saves the model choice and the highest reasoning effort on the agent's row                 |
| Usage in the GUI (`agent.planLimits`)           | `agent.planLimits`          | In the same way as `agent.modelOffer`, gives how much of the user's plan is used           |
| GUI: models and limits before the agent answers | `agent.savedFacts`          | The last models and plan limits that the daemon saved, with their time. It starts no agent |

The user logs in with the agent's own tool. Agent OS never holds the agent's login or API key.

### Adapters that Agent OS installs

A preset's adapter can come from the user (`npm i -g @agentclientprotocol/claude-agent-acp`) or
from Agent OS, after a yes. `agent.add` for a preset (no `launch`) first asks `AgentAdapters`:
when the adapter command is in neither `<home>/tools/bin` nor the PATH, it fails with
`AdapterNotInstalled` (code), unless the payload has `installAdapter: true`. The GUI then shows
"Install the Claude adapter?"; the CLI asks yes or no in a terminal, and with no terminal names
`--install-adapter`.

`AgentAdaptersBun` installs with the Bun that runs Agent OS: `bun add` into `<home>/tools` (the
`agent-os` binary acts as Bun with `BUN_BE_BUN=1`), then writes a start script (0700) in
`<home>/tools/bin` that runs the adapter's program with that Bun. A preload removes
`BUN_BE_BUN` again, so programs the adapter starts do not see it. No Node, no admin rights, no write
outside the home folder (each write passes `DeviceGuard.allowWrite`). `AgentRuntimeAcp` and the
tool check (`ToolProbeLive`) put `<home>/tools/bin` before the PATH. A failed install is
`AdapterInstallFailed` with the last lines of the output; nothing is saved. The start script holds
the path of the program that installed it: after the `agent-os` binary moves, install again.

Agents are device data, not project data: the same agents serve every project on the device.
The first agent added is the default. When it is removed, the oldest one left becomes the default.

## Where data lives

| Data                  | Place                                               | Written by     |
| --------------------- | --------------------------------------------------- | -------------- |
| Agent rows            | `agents` table of `~/.agent-os/agent-os.sqlite`     | `AgentsSqlite` |
| Agent login, API keys | The agent's own place (such as `~/.claude`), not us | The agent      |

The `agents` table has `id`, `name` (unique), `launch` (JSON of `AgentLaunch`), `protocol_version`,
`adapter_name`, `adapter_version`, `added_at`, `is_default`, `model_settings` (JSON of
`AgentModelSettings`: which model and highest effort the user wants; `Agents.changeModelSettings`
saves it (`agent.changeModelSettings`); a new agent starts with Auto and Medium as
the highest effort: [plans/model-routing.md](plans/model-routing.md)). The row schema is
the domain `Agent`.
Nothing is written in the repo clone.

The daemon saves each answer of `agent.modelOffer` and `agent.planLimits` in the
`saved_agent_facts` table (one row for each agent and kind; removed with the agent).

## The interface

```ts
AgentLaunch = Acp { command, args } | ClaudeAgentSdk {} | CodexSdk {}   // domain, tagged union
AgentAccess = "read-only" | "workspace-write"                           // domain

AgentRuntime.handshake(launch)                  -> AgentHandshake
AgentRuntime.open({ launch, cwd, access, recordUsage, resume? }) -> AgentSession   (lives in a Scope)
AgentSession.prompt(text, { outputSchema? })    -> Stream<AgentUpdate>, last = TurnEnded
TurnEnded { stopReason, result? }   // result: the final answer; JSON text with outputSchema
```

`AgentUpdate` is a tagged union. The last update of a turn is `TurnEnded`. Because the interface is
the same for every driver, use cases do not know which driver runs.

| Use case                      | Calls                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `agent add` (check the agent) | `handshake(launch)`                                                                                                |
| Refine a requirement          | `open` with `read-only`; `prompt(text, { outputSchema })`; decode `result`                                         |
| Plan a requirement            | The same, in the repo folder                                                                                       |
| Stop a run                    | Interrupt the stream (cancel the turn); close the scope (stop the agent)                                           |
| Is the user signed in?        | `signInState(launch)`: `SignedIn`, `SignedOut` or `CannotTell`                                                     |
| Sign in                       | `signIn({ launch, acpMethodId })` opens the agent's page in the browser; the end is a login or `AgentSignInFailed` |
| Not logged in                 | `AgentAuthRequired` from `open` or the first `prompt`; the CLI says how to log in, the GUI has a "Sign in" button  |

Access has two levels. `read-only` allows tool kinds `read`, `search` and `think`.
`workspace-write` also allows `edit`, `delete`, `move` and `execute`. Anything else (`fetch`, for
example) is decided by the answerer that `open` gets (`answerToolCall`); with none, it is denied.
Chat and planning open with no answerer; a task attempt gets `Permissions.answererForAttempt`.
The rules: [permissions.md](permissions.md).

`open` can also give the agent `tools` of Agent OS (`AgentTool`). The ACP driver serves them as one
MCP server, `agent_os`, inside the ACP connection: no port and no token. It allows each call to them
in each access level, because a tool decides itself what it refuses. It allows a call only when it is
surely ours (the agent listed our tools, and Claude Code names our server in the request, or Codex
named it in the call's update). An agent without `mcpCapabilities.acp` starts with no tools.

Errors (`agent/Errors.ts`): `AgentNotFound`, `AgentAlreadyExists`, `AgentStartError` (with the npm
package to install for a preset), `AgentProtocolError`, `AgentAuthRequired` (ACP `auth_required`), `AgentUsageLimitReached` (ACP `Quota exceeded`, with the reset time when the agent gives it), `AgentSignInFailed`.

## ACP driver rules (`AgentRuntimeAcp`)

- The adapter is a child process (Effect `ChildProcessSpawner`), ndjson over stdio, through the SDK's `ndJsonStream` and client app. The SDK stays behind the `AgentRuntime` interface.
- Agent OS speaks ACP 1 (`PROTOCOL_VERSION`). Another version in the answer gives `AgentProtocolError`.
- The only client capability in a session is `session.tokenUsage`: the agent reports its tokens and cost, and `recordUsage` gets them ([spending.md](spending.md)). No `fs`, no `terminal`: the agent reads and writes files itself in `cwd`. Each tool call it wants to run goes to the session's answerer (`answerToolCall`, else `answerFromAccessAlone`), as a `RequestedToolCall`. A call can wait for the user; the driver answers in the session's scope. The answer is the agent's `allow_once` or `reject_once` option. Never `allow_always`.
- Claude Code and Codex start in a mode of their own (Auto, Auto review) in which they decide and do not ask Agent OS. So the preset says what makes a session `read-only`, in two places:
  - `readOnlySession.modeThatAsks` (Claude Code `default`, Codex `read-only`; the session config option of category `mode`): the agent asks before each change, and Agent OS denies it. An agent that does not offer this mode, or does not change to it, does not start (`AgentProtocolError`).
  - `sessionMeta["read-only"]`: Claude Code gets only the tools `Read`, `Grep` and `Glob`, and no MCP server of the user. Without this, an allow rule in the user's own Claude Code settings lets a tool write without asking. The shorter tool list also costs less. Codex has a read-only sandbox for its commands and file edits, but an MCP tool that the user's Codex config approves still runs without asking and can change files.
  - An agent with no preset keeps its own mode. This is also so for an agent that you add with another command, such as a full path.
  - **Task attempts still run in the agent's own mode**, so the agent asks Agent OS only when that mode does.
- `sessionMeta` of the preset goes in `_meta` of `session/new` and `session/resume`, for each access. For a task attempt (`workspace-write`), Claude Code does not get `Agent`, `ListAgents`, `Workflow`, `ScheduleWakeup` and `ReportFindings`: a task is small, and each call to the model pays for these definitions (31 KB of tool definitions became 11 KB). The user's skills, MCP servers and other tools stay. The project's own Claude Code subagents do not run in a task, because they need `Agent`. In both levels the session has the title "Agent OS", so Claude Code does not ask a model for a title at each start and resume. In Claude Code's own session list these sessions all have that title.
- The child gets the daemon's environment (the agent finds the user's login) and nothing from the `SecretStore`. The last lines of its stderr go into `AgentStartError`.
- `signInState` asks ACP `auth/status`. `signIn` offers the client capability `auth.terminal`, then uses the auth method with the given ID: a `terminal` method (`claude-agent-acp`) is the adapter's command with the method's arguments; any other (`codex-acp`) is ACP `authenticate`. Both open the browser themselves. Then it asks `signInState` again.
- Time limits: 30 s for `initialize` (a first `npx` run is slow), 30 s for `session/new` or `session/resume`. A prompt turn has no limit here: the caller sets it.
- ACP has no structured output. The driver asks for JSON only in the prompt, removes a code fence, and puts the text in `result`. The caller decodes it. On bad JSON it asks the agent once more in the same session (`repairPrompt`), then fails.
- `open` with `resume` sends `session/resume` to an agent with that capability (Claude Code and Codex have it). If the agent refuses, such as for a session that it deleted, the driver starts a new session in the same process. `AgentSession.conversation` says which one it is: the caller then sends the whole context. `AgentSession.resumableSession` gives what the next `open` needs. A missing login or a reached usage limit is still an error. The requirement chat and the chat with a project resume. `AgentSession.tokensInContext` says how many tokens the last call to the model read (ACP `usage_update.used`).
- Closing the scope of `open` sends `session/cancel` if a turn runs, then stops the process.
- Model and effort (`open` with `model`, [plans/model-routing.md](plans/model-routing.md)): after `session/new`, the driver reads the session config options of category `model` and `thought_level` (not by id) into `AgentSession.modelOffer`. It sets the model first (a tier through the preset's `modelTiers`, found by the launch command; or the one model), because the efforts depend on the model, then the effort with `chooseEffortWithinLimit`. Each change is one `session/set_config_option`, only when the value changes. A model that the agent does not offer or refuses leaves its own, with a warning in the daemon log. An effort that it refuses fails `open` with `AgentProtocolError`: the limit is about price. `AgentSession.modelInUse` says what runs. Chat, planning and each task attempt pass `sessionModelRequestFor(agent.modelSettings, work)`. The daemon log line "Agent ... started" names the model and effort in use (and the tier in Auto).
- Plan limits: an agent with the ACP capability `quota` gets `quota/status` when someone asks (`AgentSession.planLimits`). ACP marks it unstable. `AcpPlanLimits.ts` turns its pools and meters into `PlanLimits` ([spending.md](spending.md#plan-limits)).
- The handshake is `initialize` only. A missing login shows at first use as `AgentAuthRequired` (`claude-agent-acp` answers `auth_required` to `session/prompt`, not to `session/new`), because `session/new` needs a folder and Agent OS writes nothing in a clone.

## Flows

### Add an agent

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
  A->>R: AgentRuntime.handshake launch
  R->>P: spawn, ACP initialize protocolVersion 1, no client capabilities
  alt not on PATH, exits, or 30 s pass
    R-->>A: AgentStartError with install package
  end
  P-->>R: protocolVersion 1, agentInfo name and version
  R->>P: stop the process
  A->>S: IdGenerator.make agent, insert row, isDefault when it is the first
  A-->>D: Agent
  CLI-->>U: Added claude (claude-agent-acp 0.118.0, ACP 1), default agent
```

### List and remove agents

`agent.list` selects the `agents` rows, oldest first. `agent.remove` runs one transaction: it deletes
the row, and if that row was the default, the oldest agent left becomes the default. No such agent
gives `AgentNotFound`.

### Use an agent

```mermaid
sequenceDiagram
  participant J as Use case (refinement, planning)
  participant A as Agents
  participant R as AgentRuntime
  participant P as ACP adapter
  J->>A: Agents.default
  alt no agent
    A-->>J: AgentNotFound: the user runs agent-os agent add claude
  end
  J->>R: AgentRuntime.open launch, cwd, access (in a scope)
  R->>P: spawn, initialize, session/new cwd
  alt not logged in
    P-->>R: auth_required
    R-->>J: AgentAuthRequired
  end
  J->>R: session.prompt text, outputSchema
  loop each session/update
    P-->>R: agent_message_chunk, tool_call, plan, ...
    R-->>J: AgentUpdate
    opt session/request_permission
      P->>R: tool kind, title
      R->>R: allowed by access?
      R-->>P: allow_once or reject_once
    end
  end
  P-->>R: prompt answer with stopReason
  R-->>J: TurnEnded stopReason, result
  J->>R: close the scope: cancel if a turn runs, stop the process
```
