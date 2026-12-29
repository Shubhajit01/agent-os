# Chat with a project

The box on a project's Home becomes a chat with the project. The user asks, the project answers, and
the chat starts requirements and changes settings. Asked by the user on 2026-12-29. The user chose
"a click for each big change" on the same day.

## Flow

```mermaid
flowchart TD
  you[User writes on Home] --> send["projectChat.send"]
  send --> store[(project_chat_messages)]
  send --> agent["Default agent, read-only: resumes the chat's session"]
  facts[Project facts, made by code] --> agent
  agent --> reply["AgentReply, shown while it grows: projectChat.watchReply"]
  agent -->|MCP inside ACP| tools[ProjectChatTools]
  tools -->|read| read[Requirements, tasks, logs, activity, usage, settings]
  tools -->|small and can be undone| small[Start a draft, rename, pause]
  tools -->|all other changes| card[Card: nothing changes yet]
  small -->|draft| panel[The draft's panel opens with its first message]
  card -->|user clicks| confirm["projectChat.confirmCard"]
  confirm --> usecase[The use case of the normal page]
  events[Daemon events] --> announce[Announcement, made by code] --> store
```

## Tools

| Tool                                                                                                                                                                                                            | What it does                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `list_requirements`, `read_requirement`, `list_tasks`, `read_task` (with the end of its log), `read_activity`, `read_usage`, `read_settings`, `read_permissions`                                                | Reads                                             |
| `start_requirement`                                                                                                                                                                                             | `Requirements.add`, then a `DraftStarted` message |
| `rename_requirement`, `pause_work`                                                                                                                                                                              | Changes at once                                   |
| `propose_setting`, `propose_autonomy`, `propose_permission_answer`, `propose_lock_and_plan`, `propose_plan_approval`, `propose_cancel`, `propose_discard`, `propose_retry`, `propose_resume`, `propose_run_app` | Puts a card in the chat (`ProposalCards.propose`) |

Rules:

- **The agent never makes a big change.** It reads code, logs and CI output that other people wrote,
  and such text can hold instructions. No tool calls `ProposalCards.confirm`.
- **Code writes the card.** The tool checks its input, reads the present state, and builds the
  `ProposedChange`. The GUI has the words. So the agent cannot give a card a wrong text.
- **The click uses the use case of the normal page**, with its guards and its errors. `confirm` first
  compares the card with the state (`valueNow`, `structured`, `command`, a request that still waits,
  the `reason` of a pause).
  A difference makes the card `OutOfDate`.
- **The tools reach one project**, plus the settings of the device.
- **`start_requirement` keeps the user's words.** The agent writes the ask in a clearer way, with the
  context from the chat. Code adds "In your words:" and the message as the user wrote it. At most 3
  drafts for each reply.
- **`pause_work` needs no click.** The user chose this on 2026-12-29: a pause is the safe direction, and
  "Resume" ends it. It stops the attempts that run, so the tool says to use it only when the user asks for
  it, and the chat always shows `WorkPausedFromChat` with "Resume".
- Read answers have a size limit, so one long log does not fill the session.

## Tools in `AgentRuntime`

`open` gets `tools`. The ACP driver registers one MCP server, `agent_os`, with the SDK's
`McpOverAcpProvider`, and declares it in `mcpServers` of `session/new` and `session/resume`. There is
no port and no token. An agent without the capability `mcpCapabilities.acp` starts with no tools
(`toolSupport: "CannotCallTools"`).

Both agents ask Agent OS before a call to an MCP tool. Today a `read-only` session denies it (kind
`other`). The driver allows a call when it is for its own server `agent_os`, and answers all other
calls as before. Codex leaves our server out when the user's Codex config has a server with the same
name. The driver must then not allow the calls to that other server: PR 2 proves this with a test.

Tested on 2026-12-29 with `claude-agent-acp` 0.120.1 and a fake model: the tools show in a new and in a
resumed `read-only` session, a call reaches our code, and the agent has no tool that writes. Codex
(`codex-acp` 2.18.0) reports the capability; a call is not tested. No test with a real sign-in yet.

## The session

As in the requirement chat: the agent starts for each reply and stops after it, and the next reply
resumes its session. `project_chat_sessions` holds the session. `take` and `save` follow the rules of
`RequirementChatSessions`.

| Situation                                                  | What happens                                                            |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| The session is there                                       | The prompt has the facts, what is new since the last reply, the message |
| No session, another default agent, or the agent refuses it | A new session gets the instructions, the facts and the last 20 messages |
| The last reply is more than 1 hour old                     | A new session: the agent's cache is cold, so the old one costs more     |
| The last call to the model read more than 100,000 tokens   | A new session                                                           |
| No agent                                                   | `AgentNotFound`: nothing is stored, the box shows "Add an agent"        |
| Signed out, usage limit, or another error                  | `ReplyDidNotFinish`: the message stays, "Try again"                     |
| The daemon stopped during a reply                          | `ReplyDidNotFinish` with `DaemonStopped`, found at the next start       |
| The user leaves the page                                   | The reply goes on in the daemon                                         |
| The agent cannot call tools                                | It answers from the facts, and the prompt tells it to say so            |

1 hour, 20 messages and 100,000 tokens are first guesses. Check them with real usage.

**Facts.** Code makes a short text for each prompt: how many requirements in each status, what runs, what
waits for the user, why work is paused, if the app runs. So "where are we at?" needs no tool call.

**Model.** The chat uses the `everyday` tier in Auto, as the requirement chat does. `AgentWork` gets the
case `ProjectChat`, so the Usage page shows its cost.

## Announcements

Code makes them from `DaemonEvents`, with no agent, so they cost nothing and come also when the agent is
signed out: `EveryRequirementDone` (with Run), `RequirementDone`, `TaskFailed` (with "Try again"),
`WorkPaused` (with "Resume" or the repair). When one change makes both `RequirementDone` and
`EveryRequirementDone`, only the second one comes. A restart of the daemon repeats none.

Things that wait for the user are no announcement. They stay in the rows above the box, so they do not
scroll away, and each fact shows once. A tool call gets "Allow" and "Deny" in its row.

## Home

- No message yet: Home as today, with the greeting "What do you want to do?".
- Then the chat fills the page, and the box stays at the bottom.
- On `DraftStarted`, the tab that sent the message opens the draft's panel with the draft's text as
  `firstMessage`, as Home's box does today. If the user already writes the next message, only a link shows.
  With more than one draft in a reply, only links show.
- A draft with an empty chat gets its first turn when its panel opens: the panel sends the draft's text,
  also when it opens from a link, from a list, or after the tab was closed. So a draft costs nothing until the
  user looks at it. This also holds for a draft of `req add --no-chat`.
- "New requirement" on the Requirements tab opens a box that makes a draft directly
  (`requirement.add`), so it costs no chat reply.
- The model and effort selects in Home's box set the model of the chat. A draft has its own in its panel.

## Daemon

Feature folder `chat/`: `ProjectChat`, `ProjectChatTools`, `ProposalCards`. Announcements are a
Layer that listens to `DaemonEvents`, as `DesktopAlerts` does.

RPCs (`ProjectChatRpcs.ts`): `projectChat.messages`, `projectChat.send`, `projectChat.tryReplyAgain`,
`projectChat.stopReply`, `projectChat.watchReply` (stream), `projectChat.confirmCard`,
`projectChat.declineCard`. `daemon.watch` gets `ProjectChatChanged {project}`.

Tables, removed with the project: `project_chat_messages`, `project_chat_cards`,
`project_chat_sessions`. The chat is not in `history`: it is a talk about the work, not a change of it. Each
change that a tool or a click makes is in `history` as always.

## Pull requests

1. This plan, `domain/ProjectChat.ts`, `AgentTool`, and the interfaces of `chat/`.
2. `tools` in `AgentRuntimeAcp`, with the fake agent.
3. Daemon: tables, replies, session rules, facts, the tools that read, `start_requirement`, RPCs, spending.
4. GUI: the chat on Home, `DraftStarted`, the direct box for a new requirement. The feature works from here.
5. Announcements, and Allow and Deny in the rows above the box.
6. Cards: `ProposalCards`, the `propose_…` tools, `rename_requirement` and `pause_work`.

Each PR that changes a flow updates docs/handbook.md and the KB page. PR 4 also checks the "How Agent OS
works" dialog. PR 6 moves this plan into docs/ and deletes it.
