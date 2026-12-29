# chat

The chat with a project on its Home.

- `ProjectChat`: use case. Stores the messages and runs one reply at a time for each project, in the
  daemon. A reply resumes the agent's session while it is new and small enough (`ProjectChatLive`).
- `ProjectAnnouncements`: while the daemon runs, a done requirement, a failed task and a pause by an
  error become a message in the chat, made by code.
- `ProjectChatStore`: the messages and the session, in the state database.
- `ProjectChatTools`: the tools of Agent OS that the agent can call during a reply. They read, and
  `start_requirement` starts a draft.
- `ProposalCards`: use case. A change that the agent proposes, and only a click of the user makes.
  Interface only for now.

- Plan: [docs/plans/project-chat.md](../../../../docs/plans/project-chat.md).
- Writes to disk: the tables `project_chat_messages` and `project_chat_sessions`.
- Layout rules: [docs/folder-layout.md](../../../../docs/folder-layout.md).
