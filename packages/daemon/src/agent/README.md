# agent

Coding agents on this device and the port to them (ACP).

- `Agents`: add (after an ACP handshake), list, get, default, remove. The `agents` table of `agent-os.sqlite`.
- `AgentRuntime`: port to the agent over ACP 1: `handshake`, `open` a session, `prompt`. Layer `AgentRuntimeAcp` (`@agentclientprotocol/sdk`; test fixture `live/fixtures/fake-acp-agent.ts`).
- `RunLog`: local run logs (slice 6).
- `AgentHandlers.ts`: handlers for `agent.*` RPCs (errors to `ApiError`, with the install command).

- Slice: 4 (`RunLog`: 6). Plan: [docs/slice4-agents.md](../../../../docs/slice4-agents.md).
- Writes to disk: No (`AgentRuntimeAcp` starts the adapter; the agent itself writes in its `cwd`). `AgentsSqlite` will write the `agents` rows of `agent-os.sqlite`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
