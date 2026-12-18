# Agent SDK drivers

Not built. Today `AgentRuntime` has one driver, `AgentRuntimeAcp` ([agents.md](../agents.md)). The
`AgentLaunch` union already has the cases `ClaudeAgentSdk` and `CodexSdk`, and the presets still
point to ACP adapters.

## Rule

- Use **ACP** when the agent speaks ACP itself (for example Gemini CLI).
- When the agent does not speak ACP, use the vendor's **official SDK**: `@anthropic-ai/claude-agent-sdk` for Claude Code, `@openai/codex-sdk` for Codex.
- Claude Code and Codex speak ACP only through third-party adapters, so they get SDK drivers. A user can still add any ACP program with `agent add <name> --command <cmd>`.

## Driver map

| Topic             | `Acp` (`AgentRuntimeAcp`, built)                        | `ClaudeAgentSdk` (planned)                                                               | `CodexSdk` (planned)                                                                           |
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

## Add an agent with a preset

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

## Steps

1. `AgentRuntimeClaudeSdk` (`@anthropic-ai/claude-agent-sdk`) with a fake `query` in tests.
2. `AgentRuntimeCodexSdk` (`@openai/codex-sdk`) with a fake Codex in tests.
3. `AgentRuntimeLive` (route by `launch._tag`), wired in `PlatformLive`. The presets switch: `claude` = `ClaudeAgentSdk`, `codex` = `CodexSdk`.

Steps 1 and 2 are independent. Step 3 comes after both.

## Decisions to confirm

1. Two access levels only, and no network in either. More levels come when a use case needs them.
2. After step 3, `claude` and `codex` use the SDK drivers. An agent added before stays ACP until the user removes and adds it again (no silent change of a saved row).
3. The SDK packages are daemon dependencies (they ship their agent). The user still logs in with the agent's own tool (`claude`, `codex login`).
