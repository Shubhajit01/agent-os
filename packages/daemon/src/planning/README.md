# planning

Task plans and changes to them.

- `Planning`: use case. `plan`, `tasks` (`agent-os req plan`, `agent-os tasks`): a locked
  requirement becomes a task DAG.
- `Planner`: domain service. A locked requirement to a `PlanDraft`, through an agent
  (`read-only`). Writes nothing.
- `ChangeManager`: apply a changed requirement (slice 8).

- Slice: 6a, 8. Plan: [docs/slice6-planning.md](../../../../docs/slice6-planning.md).
- Live: `PlannerAgent` (`live/`): one `read-only` agent session per plan, then `TaskGraph.derive` (rules V1 to V7).
- Writes to disk: nothing. Later `Planning` writes only through `ProjectStateStore.apply` (SQLite).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
