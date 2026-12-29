# Agent OS knowledge base

How Agent OS works today. Each page describes what the code does. Work that is not built yet is in
[plans/](plans/README.md).

| Page                                 | Read it for                                                                      |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| [handbook.md](handbook.md)           | Start here: the whole flow in plain words, from the user's view and the system's |
| [overview.md](overview.md)           | Architecture, packages, modules, user journey, device guard, invariants          |
| [folder-layout.md](folder-layout.md) | Where code goes: feature folders, layer folders, rules that lint checks          |
| [state.md](state.md)                 | Core state: the SQLite file, tables, changes, task and requirement status        |
| [setup.md](setup.md)                 | What a computer needs, and how Agent OS installs it: git, forge, agents          |
| [forge.md](forge.md)                 | Connect a forge (managed or own Gitea), secrets and credentials                  |
| [projects.md](projects.md)           | `agent-os init`, projects list and forget                                        |
| [agents.md](agents.md)               | Connect coding agents, the `AgentRuntime` interface, the ACP driver              |
| [requirements.md](requirements.md)   | Make a requirement in a chat, lock it, questions                                 |
| [planning.md](planning.md)           | `req plan`: the task graph model, facts, edges, conflicts                        |
| [execution.md](execution.md)         | Tasks run on their own: scheduler, state machines, attempts, logs                |
| [review.md](review.md)               | PRs open, are checked (M1 to M6) and merge: `PullRequestSync`                    |
| [permissions.md](permissions.md)     | What agents may do: autonomy levels, rules, tool calls that wait for you         |
| [project-chat.md](project-chat.md)   | The chat with a project on Home: its tools, cards, session and announcements     |
| [spending.md](spending.md)           | What the agents cost: what they report, how it is saved and added up             |
| [gui.md](gui.md)                     | The local GUI server: where it listens, how a browser tab signs in               |
| [daemon-log.md](daemon-log.md)       | The daemon's own log: what is in it, how long it is kept, how it is read         |
| [plans/](plans/README.md)            | What is planned and not built                                                    |

Rules for these pages:

- Write in the present tense about the code on `main`. Do not write status, dates, PR numbers or who decided.
- When a plan is built, move its content into the KB page and delete the plan.
- Name the real command, RPC, service or table, so a reader can find it in the code.
