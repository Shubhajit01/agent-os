# Plans

Work that is not built yet. The rest of `docs/` describes what the code does today. When a plan is
built, move its content into the matching KB page and delete the plan.

| Plan                                             | What it adds                                                                 | Depends on                    |
| ------------------------------------------------ | ---------------------------------------------------------------------------- | ----------------------------- |
| [task-execution.md](task-execution.md)           | Run ready tasks with an agent in worktrees; `logs <task>`                    | [planning.md](../planning.md) |
| [review-and-merge.md](review-and-merge.md)       | Open PRs for verified tasks, see merges (`Reconciler`)                       | task-execution                |
| [change-and-recovery.md](change-and-recovery.md) | Clean up and adjust the DAG after a new requirement; crash recovery; upgrade | review-and-merge              |
| [agent-sdk-drivers.md](agent-sdk-drivers.md)     | Drivers for the Claude Code and Codex SDKs behind `AgentRuntime`             | [agents.md](../agents.md)     |
| [phase-2.md](phase-2.md)                         | Web control plane, devices over WebRTC, state off the device                 | all of the above              |

Open questions:

- Task state names: this code uses `planned, claimed, running, in_review, verified, done, failed, discarded`, with `ready` derived. Confirm against the design doc diagram.
- Which agent is the first-class one: `claude-agent-acp` or `codex-acp`.
