# spending

What the coding agents cost: tokens and the agent's own cost estimate for each agent session.

- `Spending`: `recorderForNewRun` (the `recordUsage` that a use case gives to `AgentRuntime.open`),
  `overview` (the Spending page) and `ofProject` (each requirement and task).

- `SpendingHandlers.ts`: handlers for `SpendingRpcs`, transport-free.

- Docs: [docs/spending.md](../../../../docs/spending.md).
- Live: `SpendingSqlite` (`live/`). The totals are pure functions in `@agent-os/domain`
  (`Spending.ts`).
- Writes to disk: the `agent_runs` table (SQLite), through `SqlClient`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
