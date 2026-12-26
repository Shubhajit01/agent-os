# planning

Task plans and changes to them.

- `Planning`: use case. `planRequirement`, `tasks` (`agent-os req plan`, `agent-os tasks`): a locked
  requirement becomes a task DAG. `planningProgress`: how the last plan of each requirement goes.
- `Planner`: domain service. A locked requirement to a `PlanDraft`, through an agent
  (`read-only`). Writes nothing.
- `ChangeManager`: use case. A new requirement replaces an old one, or the user cancels one: the
  old unfinished tasks are discarded (`req change`, `req cancel`). Live: `ChangeManagerLive`.
- `PlanningHandlers.ts`: handlers for `PlanningRpcs` (transport-free).

- Docs: [docs/planning.md](../../../../docs/planning.md).
- Live: `PlannerAgent` (`live/`): one `read-only` agent session per plan, then `TaskGraph.deriveDependenciesAndConflicts`
  (rules V1 to V7). `PlanningLive`: open work, one plan per project at a time, derived edges in
  one transaction. Both wired in `PlatformLive`; the Unix socket server serves `PlanningRpcs`.
- Writes to disk: only through `ProjectStateStore.applyChange` (SQLite).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
