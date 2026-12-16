# requirement

Requirements and the questions about them.

- `Requirements`: use case. `add`, `list`, `get` (`agent-os req add`, `req list`, `req show`).
- `Discussions`: use case. `listOpen`, `answer` (`agent-os discuss`, `discuss answer`).
- `RequirementHandlers.ts`: handlers for `requirement.*` and `discussion.*` RPCs (transport-free).
- `RequirementCompiler`: port. Requirement text to the hidden schema, through an agent.

- Slice: 5. Plan: [docs/slice5-requirements.md](../../../../docs/slice5-requirements.md).
- Live: `RequirementsLive`, `DiscussionsLive` (`live/`), on `ProjectStateStore`, wired in
  `PlatformLive`; the Unix socket server serves `RequirementRpcs`.
- Writes to disk: only through `ProjectStateStore.apply` (SQLite).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
