# agent

Coding agents on this device and the one port to them: ACP when the agent speaks it, else the vendor SDK.

- `Agents`: add (after an ACP handshake), list, get, default, remove. The `agents` table of `agent-os.sqlite`.
- `AgentRuntime`: the one port to agents: `handshake`, `open` a session with an `access` level, `prompt` (optional `outputSchema`). Drivers by `launch._tag`: `AgentRuntimeAcp` (`@agentclientprotocol/sdk`; test fixture `live/fixtures/fake-acp-agent.ts`); Claude Agent SDK and Codex SDK drivers after approval.
- `agentJsonTurn` (`live/AgentJsonTurn.ts`): one prompt in a new session whose answer is JSON of a Schema. Used by refinement and planning.
- `RunLog`: local run logs (slice 6).
- `AgentHandlers.ts`: handlers for `agent.*` RPCs (errors to `ApiError`, with the install command).

- Slice: 4 (`RunLog`: 6). Plans: [docs/slice4-agents.md](../../../../docs/slice4-agents.md), [docs/agent-drivers.md](../../../../docs/agent-drivers.md).
- Live: `AgentRuntimeAcp`, `AgentsSqlite`, wired in `PlatformLive`; the Unix socket server serves `AgentRpcs`.
- Writes to disk: `AgentsSqlite` writes the `agents` rows of `agent-os.sqlite` (migrations `3_agents`, `4_agent_drivers`). `AgentRuntimeAcp` writes nothing; the agent itself works in its `cwd`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
