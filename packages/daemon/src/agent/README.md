# agent

Coding agents on this device and the one port to them: ACP when the agent speaks it, else the vendor SDK.

- `Agents`: add (after an ACP handshake), list, get, default, remove. The `agents` table of `agent-os.sqlite`.
- `AgentRuntime`: the one port to agents: `handshake`, `open` a session with an `access` level and a `recordUsage` (what it costs, see `spending`), `prompt` (optional `outputSchema`). Drivers by `launch._tag`: `AgentRuntimeAcp` (`@agentclientprotocol/sdk`; test fixture `live/fixtures/fake-acp-agent.ts`); Claude Agent SDK and Codex SDK drivers after approval.
- `agentJsonTurn` (`live/AgentJsonTurn.ts`): one prompt in a new session whose answer is JSON of a Schema. Used by refinement and planning.
- `ModelRouter`: the model and reasoning effort of each session, from the user's settings for the agent (Auto, the agent's own choice, or one model; a highest effort) and how hard the work is. Interface only: [plan](../../../../docs/plans/model-routing.md).
- `RunLog`: run logs per task attempt. Live: `RunLogFile` (`live/`), JSONL files; `follow` gives
  past lines, then live ones until the attempt ends.
- `AgentHandlers.ts`: handlers for `agent.*` RPCs (errors to `ApiError`, with the install command).

- Docs: [docs/agents.md](../../../../docs/agents.md).
- Live: `AgentRuntimeAcp`, `AgentsSqlite`, wired in `PlatformLive`; the Unix socket server serves `AgentRpcs`.
- Writes to disk: `AgentsSqlite` writes the `agents` rows of `agent-os.sqlite` (migrations `3_agents`, `4_agent_drivers`). `AgentRuntimeAcp` writes nothing; the agent itself works in its `cwd`. `RunLogFile` writes
  `~/.agent-os/runs/<project>/<task>/<attempt>.jsonl` (0600, folders 0700) after `DeviceGuard.allowWrite`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
