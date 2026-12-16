# agent

Coding agents on this device and the port to them (ACP).

- `Agents`: add (after an ACP handshake), list, get, default, remove. The `agents` table of `agent-os.sqlite`.
- `AgentRuntime`: port to the agent over ACP 1: `handshake`, `open` a session, `prompt`. Layer `AgentRuntimeAcp` (`@agentclientprotocol/sdk`; test fixture `live/fixtures/fake-acp-agent.ts`).
- `RunLog`: local run logs (slice 6).
- `AgentHandlers.ts`: handlers for `agent.*` RPCs (errors to `ApiError`, with the install command).

- Slice: 4 (`RunLog`: 6). Plan: [docs/slice4-agents.md](../../../../docs/slice4-agents.md).
- Live: `AgentRuntimeAcp`, `AgentsSqlite`, wired in `PlatformLive`; the Unix socket server serves `AgentRpcs`.
- Writes to disk: `AgentsSqlite` writes the `agents` rows of `agent-os.sqlite` (migration `3_agents`). `AgentRuntimeAcp` writes nothing; the agent itself works in its `cwd`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
