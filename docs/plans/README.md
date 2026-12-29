# Plans

Work that is not built yet. The rest of `docs/` describes what the code does today. When a plan is
built, move its content into the matching KB page and delete the plan.

| Plan                                         | What it adds                                                        | Depends on                            |
| -------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------- |
| [agent-sdk-drivers.md](agent-sdk-drivers.md) | Drivers for the Claude Code and Codex SDKs behind `AgentRuntime`    | [agents.md](../agents.md)             |
| [local-gui.md](local-gui.md)                 | The GUI: a browser tab that the daemon serves, its screens, rules   | [handbook.md](../handbook.md)         |
| [gui-design-system.md](gui-design-system.md) | More UI SDK parts, and the screen that each one helps               | [local-gui.md](local-gui.md)          |
| [model-routing.md](model-routing.md)         | Agent OS chooses the model and effort of each session, with a limit | [agents.md](../agents.md)             |
| [project-chat.md](project-chat.md)           | The box on Home becomes a chat with the project                     | [requirements.md](../requirements.md) |
| [phase-2.md](phase-2.md)                     | Web control plane, devices over WebRTC, state off the device        | all of the above                      |

Later, with no plan yet:

- Forge webhooks in place of the review poll (Phase 2).
- Stacked branches: start a dependent when its provider is mergeable, not merged.
- A GitHub `ForgeApi` adapter.
- `agent-os upgrade`: self-update from GitHub Releases (the `release` workflow makes them).
- A seeded simulation that checks all 9 invariants through crashes. Each crash case has its own
  test now.

Open questions:

- Task state names: this code uses `planned, claimed, running, in_review, verified, done, failed, discarded`, with `ready` derived. Confirm against the design doc diagram.
- Which agent is the first-class one: `claude-agent-acp` or `codex-acp`.
