# requirement

Requirements, their refinement chat, and the questions about them.

- `Requirements`: use case. `add`, `list`, `get` (`agent-os req add`, `req list`, `req show`), and
  `changeName` (GUI).
- `RequirementRefinement`: use case. `chat`, `messages`, `lock` (`agent-os req chat`, `req log`,
  `req lock`), and `discardDraft` (GUI): a draft is shaped in a chat with an agent, then locked or
  discarded.
- `Discussions`: use case. `listOpen`, `answer` (`agent-os discuss`, `discuss answer`). Deferred:
  nothing opens a discussion now.
- `RequirementHandlers.ts`: handlers for `RequirementRpcs` (transport-free).
- `RequirementRefinementHandlers.ts`: handlers for `RequirementRefinementRpcs` (transport-free).

- Docs: [docs/requirements.md](../../../../docs/requirements.md).
- Live: `RequirementsLive`, `DiscussionsLive` (`live/`), on `ProjectStateStore`, wired in
  `PlatformLive`; `RequirementRefinementLive` (one `read-only` agent session per turn); the Unix socket server serves `RequirementRpcs` and
  `RequirementRefinementRpcs`.
- Writes to disk: only through `ProjectStateStore.applyChange` (SQLite).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
