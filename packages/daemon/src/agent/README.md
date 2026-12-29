# agent

Coding agents on this device and the one port to them: ACP when the agent speaks it, else the vendor SDK.

- `Agents`: add (after an ACP handshake), list, get, default, remove, and the agent's model settings (`changeModelSettings`, [plan](../../../../docs/plans/model-routing.md)). The `agents` table of `agent-os.sqlite`.
- `Agents.planLimits`: how much of the user's plan is used, from the agent; nothing is saved.
- `AgentRuntime`: the one port to agents: `handshake`, `open` a session with an `access` level and a `recordUsage` (what it costs, see `spending`), `prompt` (optional `outputSchema`). Drivers by `launch._tag`: `AgentRuntimeAcp` (`@agentclientprotocol/sdk`; test fixture `live/fixtures/fake-acp-agent.ts`); Claude Agent SDK and Codex SDK drivers after approval. `open` can give the agent `tools` (`AgentTool`): the ACP driver serves them as the MCP server `agent_os` inside the ACP connection (`live/AcpToolServer.ts`) and allows each call to them.
- `agentJsonTurn` (`live/AgentJsonTurn.ts`): one prompt in a session, new or resumed (`resume`), whose answer is JSON of a Schema. An answer that cannot be used is repaired once in the same session (`repairPrompt`). Used by refinement and planning.
- `RunLog`: run logs per task attempt. Live: `RunLogFile` (`live/`), JSONL files; `follow` gives
  past lines, then live ones until the attempt ends.
- `AgentHandlers.ts`: handlers for `agent.*` RPCs (errors to `ApiError`, with the install command).

- Docs: [docs/agents.md](../../../../docs/agents.md).
- Live: `AgentRuntimeAcp`, `AgentsSqlite`, wired in `PlatformLive`; the Unix socket server serves `AgentRpcs`.
- Writes to disk: `AgentsSqlite` writes the `agents` rows of `agent-os.sqlite` (migrations `3_agents`, `4_agent_drivers`). `AgentRuntimeAcp` writes nothing; the agent itself works in its `cwd`. `RunLogFile` writes
  `~/.agent-os/runs/<project>/<task>/<attempt>.jsonl` (0600, folders 0700) after `DeviceGuard.allowWrite`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
