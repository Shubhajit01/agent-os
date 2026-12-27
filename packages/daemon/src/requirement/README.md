# requirement

Requirements, their refinement chat, and the questions about them.

- `Requirements`: use case. `add`, `list`, `get` (`agent-os req add`, `req list`, `req show`), and
  `changeName` (GUI).
- `RequirementRefinement`: use case. `chat`, `messages`, `lock` (`agent-os req chat`, `req log`,
  `req lock`), and `discardDraft` (GUI): a draft is shaped in a chat with an agent, then locked or
  discarded.
- `RequirementChatSessions`: the agent session that the next reply of a chat resumes.
- `Discussions`: use case. `listOpen`, `answer` (`agent-os discuss`, `discuss answer`). Deferred:
  nothing opens a discussion now.
- `RequirementHandlers.ts`: handlers for `RequirementRpcs` (transport-free).
- `RequirementRefinementHandlers.ts`: handlers for `RequirementRefinementRpcs` (transport-free).

- Docs: [docs/requirements.md](../../../../docs/requirements.md).
- Live: `RequirementsLive`, `DiscussionsLive` (`live/`), on `ProjectStateStore`, wired in
  `PlatformLive`; `RequirementRefinementLive` (one `read-only` agent process per turn; it resumes the session of the last turn); the Unix socket server serves `RequirementRpcs` and
  `RequirementRefinementRpcs`.
- Writes to disk: through `ProjectStateStore.applyChange` (SQLite), and `RequirementChatSessionsSqlite` (table
  `requirement_chat_sessions`).
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
