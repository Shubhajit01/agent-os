# Plans

Work that is not built yet. The rest of `docs/` describes what the code does today. When a plan is
built, move its content into the matching KB page and delete the plan.

| Plan                                             | What it adds                                                                 | Depends on                |
| ------------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------- |
| [change-and-recovery.md](change-and-recovery.md) | Clean up and adjust the DAG after a new requirement; crash recovery; upgrade | [review.md](../review.md) |
| [agent-sdk-drivers.md](agent-sdk-drivers.md)     | Drivers for the Claude Code and Codex SDKs behind `AgentRuntime`             | [agents.md](../agents.md) |
| [phase-2.md](phase-2.md)                         | Web control plane, devices over WebRTC, state off the device                 | all of the above          |

Later, with no plan yet:

- Delete the local branch `agent-os/<task>` of a `done` or `failed` task. The work tree goes after each attempt.
- Forge webhooks in place of the review poll (Phase 2).
- Stacked branches: start a dependent when its provider is mergeable, not merged.
- A GitHub `ForgeApi` adapter.

Open questions:

- Task state names: this code uses `planned, claimed, running, in_review, verified, done, failed, discarded`, with `ready` derived. Confirm against the design doc diagram.
- Which agent is the first-class one: `claude-agent-acp` or `codex-acp`.
