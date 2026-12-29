# Model routing

Agent OS chooses the model and the reasoning effort of each agent session. Hard work gets the best
model, usual work an everyday model. The user sets, for each agent, which model to use and the
highest effort. This is the first step of cost control. Owner's ask: 2026-12-27.

## What the user sets

For each agent, in Settings (GUI) or with an RPC. Saved on the agent's row (`agents.model_settings`,
`Agent.modelSettings`), because each agent has its own models:

| Setting                  | Values                                                           | Default |
| ------------------------ | ---------------------------------------------------------------- | ------- |
| Model                    | Auto, the agent's own choice, or one model that the agent offers | Auto    |
| Highest reasoning effort | No limit, or one effort that the agent offers (such as Medium)   | Medium  |

- **The agent's own choice**: Agent OS sets no model, as before this plan.
- **Auto**: Agent OS chooses a tier for each session (below).
- **The effort limit** applies to every choice: Auto, one model, a retry, planning, chat, and also
  the agent's own choice. The effort is tied directly to the price.
- Default model: Auto (cost plan step 4, 2026-12-27; migration 21 also changes agents that had the agent's
  own choice). Not tried with a real Claude Code and Codex sign-in: a tier that the agent does not offer
  leaves the agent's own model, with a log line.
- Default effort limit: Medium (owner, 2026-12-27). The best tier wants High, so it runs at Medium
  until the user chooses High or No limit. Migration 14 gives Medium to every agent that had no
  limit: the setting shipped the same day, so no user chose No limit yet.

Domain: `AgentModelSettings` = `AgentModelChoice` (`AgentsOwnChoice` | `Auto` | `OneModel`) and
`AgentEffortLimit` (`NoLimit` | `UpTo`), in `packages/domain/src/ModelRouting.ts`.

### The effort of one requirement

The owner (2026-12-27): the user also chooses the highest effort in the requirement.
`Requirement.effortLimit` (an `AgentEffortLimit`) is not set until the user chooses; not set means
the agent's limit. When set, it replaces the agent's limit for the requirement's chat, planning and
task attempts, also above it:
High in a requirement runs High there only. `modelSettingsForRequirement` makes the settings that
`sessionModelRequestFor` gets. RPC `requirement.changeEffortLimit`, change
`requirement.effortLimit.changed` (no `effortLimit`: the agent's limit again), at any status; a session that runs keeps its effort.

### The model of one requirement

The owner (2026-12-29): the user also chooses the model in the requirement, so the user has the
control. `Requirement.modelChoice` (an `AgentModelChoice`) is not set until the user chooses; not set
means the agent's model setting. It works as the effort: `modelSettingsForRequirement`, RPC
`requirement.changeModelChoice`, change `requirement.modelChoice.changed`. One model stays that model
for all work of the requirement, also on a retry.

## How Auto chooses

Three tiers. Each agent preset (`AGENT_PRESETS[...].modelTiers`) maps a tier to a part of a model
name and an effort. Agent OS never stores a model id: model lists change often.

| Tier       | Claude Code      | Codex                           |
| ---------- | ---------------- | ------------------------------- |
| `best`     | Opus, `high`     | the agent's own model, `high`   |
| `everyday` | Sonnet, `medium` | the agent's own model, `medium` |
| `light`    | Haiku, `low`     | a `mini` model, `low`           |

`chooseModelTier(work)` (domain, pure):

| Work                                                                  | Tier                          |
| --------------------------------------------------------------------- | ----------------------------- |
| Planning                                                              | `best`                        |
| Requirement chat                                                      | `everyday`                    |
| A task: `complexity` `small` / `usual` (or absent) / `hard`           | `light` / `everyday` / `best` |
| The task `alters` a contract on `main`, or 3 tasks need its contracts | at least `everyday`           |
| After a failed attempt, a retry by the user, or a rework round        | one tier up                   |

A pause, a daemon stop or a device problem is not a failed attempt: the tier stays.

The planner states `TaskSpec.complexity`, as it states the other facts. Code can only raise the
tier. Planning is always `best`: a bad plan makes every task bad, and planning is a small part of
the cost.

## How the driver applies it

ACP 1 has session config options. `session/new` answers with `configOptions`; the client changes
one with `session/set_config_option`. Checked in the adapter code (not yet with a real sign-in):

| Adapter                    | Model option              | Effort option                                |
| -------------------------- | ------------------------- | -------------------------------------------- |
| `claude-agent-acp` 0.120.1 | `model`, category `model` | `effort`, category `thought_level`           |
| `codex-acp` 2.18.0         | `model`, category `model` | `reasoning_effort`, category `thought_level` |

```mermaid
sequenceDiagram
  participant U as Use case (chat, planning, task attempt)
  participant A as Agents
  participant R as AgentRuntimeAcp
  participant P as ACP adapter
  U->>A: get or default
  A-->>U: Agent with modelSettings
  U->>U: sessionModelRequestFor(modelSettings, work): chooseModelTier for Auto
  U->>R: open({ ..., model })
  R->>P: session/new
  P-->>R: configOptions: models, efforts (low to high), current values
  R->>R: findModelForTier (preset map) or the one model
  R->>P: session/set_config_option model (when it changes)
  R->>R: chooseEffortWithinLimit (wanted effort, current, limit)
  R->>P: session/set_config_option effort (when it changes)
  R-->>U: AgentSession with modelOffer and modelInUse
```

Rules:

- The driver finds the options by **category** (`model`, `thought_level`), not by id.
- A value that the agent does not offer leaves the agent's own, with one line in the daemon log.
- Efforts are compared by their place in the agent's list. A limit that the model in use does not
  offer counts as the highest offered effort below it (by common names such as `low`, `medium`,
  `high`); an unknown limit counts as the lowest offered effort, because the limit is about price.
- The change applies to this session only. The user's own settings in the agent stay as they are.

## Interfaces (this PR)

- Domain `ModelRouting.ts`: the types above, `chooseModelTier`, `sessionModelRequestFor`,
  `findModelForTier`, `chooseEffortWithinLimit`, with property tests. `TaskSpec.complexity`
  (optional). Presets get `modelTiers`.
- `AgentRuntime.open` gets `model?`; `AgentSession` gets `modelOffer?` and `modelInUse?`.
- `Agent.modelSettings` (column `model_settings`, migration `13_agent_model_settings`, default
  `DEFAULT_AGENT_MODEL_SETTINGS`) and `Agents.changeModelSettings`. No new service: the settings
  belong to the agent, and the choice is a pure function that the callers run after `Agents.get`.
- Settings are not checked against what the agent offers: the GUI offers only those values, and a
  value that the agent no longer offers leaves the agent's own at the session.

## PR order (1 to 5 are built, except the model on the run log and task detail)

1. Interfaces and this plan.
2. `AgentRuntimeAcp` applies `model` and fills `modelOffer`; the fake ACP agent gets model and effort
   options. A check with a real sign-in of both adapters.
3. `Agents.modelOffer` (opens a session in the Agent OS home folder, no prompt, as `add` uses
   `handshake`); RPCs `agent.changeModelSettings`, `agent.modelOffer`.
4. The planner states `complexity`; refinement, planning and the task runner call `sessionModelRequestFor`.
   The daemon log names the model, effort and tier of each session. Handbook and KB pages.
5. GUI: two selects on the agent in Settings. The run log and the task detail show the model in use
   (`AgentSession.modelInUse`).
6. The effort of one requirement: domain, change, RPC and callers (PR 220); then a select beside
   the agent's name in the requirement panel.
7. `agent_runs.model_in_use` saves the model of each run. Later: Spending by model.

## Risks

- Not run with a real sign-in yet: PR 2 checks it.
- With a subscription, a cheaper model saves plan limits, not money. The GUI says so.
- The planner can judge a task too easy: a retry goes one tier up, and the daemon log shows the tier (the run log and task detail
  in step 5).
