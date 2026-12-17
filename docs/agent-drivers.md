# Agent drivers: one interface, ACP or the vendor SDK

Status: interfaces merged (PR 63, 2026-12-16). Only `AgentRuntimeAcp` is live. PRs 2 to 4 below (SDK drivers, router, preset switch) wait for the owner's approval of the decisions.

## Rule (owner, 2026-12-16)

- Agent OS has **one** interface to coding agents: `AgentRuntime` (daemon, `agent/`). Every
  use case calls only this interface.
- Behind it, Agent OS has its **own** driver for each way to reach an agent.
- Use **ACP** when the agent speaks ACP itself (for example Gemini CLI).
- When the agent does not speak ACP, use the vendor's **official SDK**:
  - Claude Code: `@anthropic-ai/claude-agent-sdk`.
  - Codex: `@openai/codex-sdk`.
- Claude Code and Codex speak ACP only through third-party adapters
  (`@agentclientprotocol/claude-agent-acp`, `codex-acp`). Thus they get SDK drivers. A user can
  still add any ACP program with `agent add <name> --command <cmd>`.

## The interface

```ts
AgentLaunch = Acp { command, args } | ClaudeAgentSdk {} | CodexSdk {}   // domain, tagged union
AgentAccess = "read-only" | "workspace-write"                           // domain

AgentRuntime.handshake(launch)                  -> AgentHandshake
AgentRuntime.open({ launch, cwd, access })      -> AgentSession   (lives in a Scope)
AgentSession.prompt(text, { outputSchema? })    -> Stream<AgentUpdate>, last = TurnEnded
TurnEnded { stopReason, result? }   // result: the final answer; JSON text with outputSchema
```

Changes from slice 4:

| Before (slice 4)                               | Now                                  | Why                                                      |
| ---------------------------------------------- | ------------------------------------ | -------------------------------------------------------- |
| `AgentLaunch = { command, args }`              | Tagged union, one case per driver    | The SDK drivers need no command                          |
| `open({ ..., permissions: PermissionPolicy })` | `open({ ..., access: AgentAccess })` | Codex has no per-call callback; one rule for all drivers |
| `prompt(text)`                                 | `prompt(text, { outputSchema? })`    | The compile step needs a typed answer (slice 5)          |
| `TurnEnded { stopReason }`                     | `TurnEnded { stopReason, result? }`  | The final answer, the same for every driver              |
| `AgentHandshake.protocolVersion` required      | Optional (ACP only)                  | SDKs have no ACP version                                 |
| `agents` columns `command`, `args`             | `launch` (JSON of `AgentLaunch`)     | Migration `4_agent_drivers`; old rows become `Acp`       |

The interface is the same for every driver, so `Agents`, the compile job (slice 5) and the
task runner (slice 6) do not know which driver runs.

## Use cases the interface covers

| Use case                      | Calls                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `agent add` (check the agent) | `handshake(launch)`                                                               |
| Compile a requirement (5)     | `open` with `read-only`; `prompt(text, { outputSchema })`; decode `result`        |
| Run a task (6)                | `open` with `workspace-write` in the task's worktree; updates to the run log      |
| Follow-up question in a run   | A second `prompt` on the same session (the agent keeps the conversation)          |
| Stop a run                    | Interrupt the stream (cancel the turn); close the scope (stop the agent)          |
| Not logged in                 | `AgentAuthRequired` from `open` or the first `prompt`; the CLI says how to log in |

## Driver map

| Topic             | `Acp` (`AgentRuntimeAcp`, live)                         | `ClaudeAgentSdk` (after approval)                                                        | `CodexSdk` (after approval)                                                                    |
| ----------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Start             | Child process, ndjson over stdio                        | `query({ prompt: AsyncIterable, options: { cwd } })`                                     | `new Codex().startThread({ workingDirectory: cwd })`                                           |
| Handshake         | `initialize` (ACP 1)                                    | Start a query, `initializationResult()`, then close                                      | Run the bundled `codex --version`                                                              |
| `read-only`       | Allow tool kinds `read`, `search`, `think`              | Allow `Read`, `Glob`, `Grep` only (`canUseTool` denies the rest)                         | `sandboxMode: "read-only"`, `approvalPolicy: "never"`                                          |
| `workspace-write` | Also `edit`, `delete`, `move`, `execute`                | Also `Edit`, `Write`, `Bash`                                                             | `sandboxMode: "workspace-write"`, `approvalPolicy: "never"`                                    |
| Network           | Kind `fetch` always denied                              | `WebFetch`, `WebSearch` denied                                                           | `networkAccessEnabled: false`                                                                  |
| Permission answer | `allow_once` or `reject_once`, never `*_always`         | `canUseTool` result `allow` or `deny`                                                    | None: the sandbox enforces it                                                                  |
| Updates           | `session/update` to `AgentUpdate` (`AcpUpdates.ts`)     | `assistant` text and thinking, `tool_use` and `tool_result` blocks                       | `item.*` events: `agent_message`, `reasoning`, `command_execution`, `file_change`, `todo_list` |
| Structured output | Prompt asks for JSON only; a code fence is removed      | `outputFormat: { type: "json_schema", schema }`                                          | `runStreamed(text, { outputSchema })`                                                          |
| `result`          | Message text after the last tool call                   | `result` message (`structured_output` with a schema)                                     | `turn.completed` final response                                                                |
| Stop reasons      | ACP `stopReason`                                        | `success` = `end_turn`; `error_max_turns` = `max_turn_requests`; interrupt = `cancelled` | `turn.completed` = `end_turn`; abort = `cancelled`; `turn.failed` = `AgentProtocolError`       |
| Cancel a turn     | `session/cancel`                                        | `query.interrupt()`                                                                      | `AbortSignal` of the turn                                                                      |
| Login             | ACP `auth_required` = `AgentAuthRequired`               | Auth error result = `AgentAuthRequired`                                                  | Auth error event = `AgentAuthRequired`                                                         |
| Secrets           | None from Agent OS: the agent uses the user's own login | Same                                                                                     | Same                                                                                           |

All three drivers stay behind `AgentRuntime`; the SDKs are imported only in their `live/`
files. `AgentRuntimeLive` sends each call to the driver of `launch._tag`.

## Flows

### Open a session and prompt (every driver)

```mermaid
sequenceDiagram
  participant J as Compile job or task runner
  participant R as AgentRuntimeLive
  participant D as Driver (Acp, ClaudeAgentSdk or CodexSdk)
  participant G as Agent
  J->>R: open launch, cwd, access (in a scope)
  R->>D: the driver of launch._tag
  D->>G: start in cwd with access
  alt not logged in
    G-->>D: auth error
    D-->>J: AgentAuthRequired
  end
  J->>D: session.prompt text, outputSchema
  loop each agent event
    G-->>D: text, thought, plan, tool call
    D-->>J: AgentUpdate
    opt tool call needs a decision (ACP, Claude)
      D->>D: allowed by access?
      D-->>G: allow once or deny
    end
  end
  G-->>D: end of turn
  D-->>J: TurnEnded stopReason, result
  J->>D: close the scope: cancel a running turn, stop the agent
```

### Add an agent

```mermaid
flowchart TD
  A[agent add name] --> B{--command given?}
  B -- yes --> C[launch = Acp command, args]
  B -- no --> D{preset for name?}
  D -- no --> E[AgentStartError: give its command]
  D -- yes --> F[launch = preset: claude = ClaudeAgentSdk, codex = CodexSdk]
  C --> G[AgentRuntime.handshake launch]
  F --> G
  G -- fails --> H[AgentStartError or AgentProtocolError, nothing written]
  G -- ok --> I[insert agents row with launch JSON]
```

## PRs

1. **This PR (interfaces)**: domain `AgentLaunch` union, `AgentAccess`, `launchName`,
   `TurnEnded.result`; `AgentRuntime` with `access` and `outputSchema`; `AgentRuntimeAcp` maps
   `access` and fills `result`; migration `4_agent_drivers`; CLI shows the launch; this doc.
   Presets stay ACP, so `agent add claude` does not change yet.
2. `AgentRuntimeClaudeSdk` (`@anthropic-ai/claude-agent-sdk`) with a fake `query` in tests.
3. `AgentRuntimeCodexSdk` (`@openai/codex-sdk`) with a fake Codex in tests.
4. `AgentRuntimeLive` (route by `launch._tag`), wired in `PlatformLive`; presets switch:
   `claude` = `ClaudeAgentSdk`, `codex` = `CodexSdk`.

PRs 2 and 3 are independent. PR 4 comes after both.

## Decisions for the owner

1. Two access levels only, and no network in either. More levels come when a use case needs
   them.
2. ACP has no structured output: the ACP driver asks for JSON in the prompt; the caller decodes
   `result` and fails on bad JSON. The SDK drivers use the SDK's own JSON Schema option.
3. After PR 4, `claude` and `codex` use the SDK drivers. An agent added before stays ACP until
   the user removes and adds it again (no silent change of a saved row).
4. The SDK packages are daemon dependencies (they ship their agent). The user still logs in
   with the agent's own tool (`claude`, `codex login`).
