# planning

Task plans and changes to them.

- `Planning`: use case. `plan`, `tasks` (`agent-os req plan`, `agent-os tasks`): a locked
  requirement becomes a task DAG.
- `Planner`: domain service. A locked requirement to a `PlanDraft`, through an agent
  (`read-only`). Writes nothing.
- `ChangeManager`: use case. A new requirement replaces an old one, or the user cancels one: the
  old unfinished tasks are discarded (slice 8, `req change`, `req cancel`). No live Layer yet.
- `PlanningHandlers.ts`: handlers for `PlanningRpcs` (transport-free).

- Docs: [docs/planning.md](../../../../docs/planning.md).
- Live: `PlannerAgent` (`live/`): one `read-only` agent session per plan, then `TaskGraph.derive`
  (rules V1 to V7). `PlanningLive`: open work, one plan per project at a time, derived edges in
  one transaction. Both wired in `PlatformLive`; the Unix socket server serves `PlanningRpcs`.
- Writes to disk: only through `ProjectStateStore.apply` (SQLite).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
