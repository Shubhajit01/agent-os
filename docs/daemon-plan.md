# Daemon plan: user journey, modules, services

Status: service interfaces only. No live Layers yet. The owner approves the interfaces
before any Layer is written.

## Workflow (owner's rule)

1. Think about the requirement.
2. Break it into modules.
3. Write the service interfaces (Effect `Context.Service`), no implementation.
4. Owner approves the interfaces.
5. Iterate on the plan, then owner approves it.
6. Implement Layers (fake first, then live), with tests.
7. One PR per step, on its own branch.

## User journey

| #   | Step                 | Command                                        |
| --- | -------------------- | ---------------------------------------------- |
| 1   | Install              | one binary `agent-os`; `agent-os doctor`       |
| 2   | Start the daemon     | `agent-os daemon start`, `status`, `stop`      |
| 3   | Connect a forge      | `agent-os forge setup` (local Gitea in Docker) |
| 4   | Init a project       | `agent-os init` in a git repo                  |
| 5   | Connect an agent     | `agent-os agent add claude` (ACP handshake)    |
| 6   | Give a requirement   | `agent-os req add "..."`                       |
| 7   | Answer questions     | `agent-os discuss`                             |
| 8   | Watch the plan run   | `agent-os tasks`, `agent-os logs <task>`       |
| 9   | Review and merge     | merge the PR in the forge                      |
| 10  | Change a requirement | `agent-os req edit`                            |
| 11  | Restart or crash     | automatic recovery on start                    |
| 12  | Upgrade or remove    | `agent-os upgrade`, `agent-os uninstall`       |

## Packages

| Package              | Holds                                                                |
| -------------------- | -------------------------------------------------------------------- |
| `@agent-os/domain`   | IDs, models, the event schemas, domain errors. Pure `effect/Schema`. |
| `@agent-os/protocol` | `DaemonRpcs`: the local API (`effect/rpc`), grouped by journey step. |
| `@agent-os/daemon`   | Service interfaces by module (below). Layers come later.             |

## Modules and services

| Module      | Service                                                           | Kind                            | Journey  | Slice |
| ----------- | ----------------------------------------------------------------- | ------------------------------- | -------- | ----- |
| platform    | `Home`, `DeviceIdentity`, `IdGenerator`, `Lifecycle`, `ToolProbe` | infra                           | 1, 2, 11 | 1     |
| forge       | `ForgeSetup`                                                      | use case                        | 3        | 2     |
| forge       | `Forge`                                                           | port (fake, Gitea, GitHub)      | 3, 8, 9  | 2     |
| forge       | `Outbox`                                                          | infra                           | 8, 9, 11 | 6     |
| git         | `Git`                                                             | port (git CLI)                  | 4, 8     | 3, 6  |
| ledger      | `KeyStore`, `Signer`                                              | infra                           | 4        | 3     |
| ledger      | `EventStore`                                                      | port (per-event files on a ref) | 4, 11    | 3     |
| ledger      | `EventLog`                                                        | use case: the only write path   | all      | 3     |
| state       | `Projector`, `ProjectState`                                       | read model (SQLite)             | all      | 3     |
| project     | `Projects`                                                        | use case                        | 4        | 3     |
| agent       | `Agents`                                                          | use case                        | 5        | 4     |
| agent       | `AgentRuntime`                                                    | port (fake, ACP)                | 5, 6, 8  | 4     |
| agent       | `RunLog`                                                          | infra (local only)              | 8        | 6     |
| requirement | `Requirements`, `Discussions`                                     | use case                        | 6, 7, 10 | 5     |
| requirement | `RequirementCompiler`                                             | domain service (via agent)      | 6        | 5     |
| planning    | `Planner`                                                         | domain service (via agent)      | 8        | 6     |
| planning    | `ChangeManager`                                                   | use case                        | 10       | 8     |
| execution   | `Claims`                                                          | use case                        | 8, 11    | 6     |
| execution   | `TaskRunner`, `Scheduler`                                         | use case                        | 8        | 6     |
| execution   | `Reconciler`                                                      | use case                        | 9, 11    | 7     |

Rules:

- Every state change goes through `EventLog.record` (sign, append, project).
- `Planner` and `RequirementCompiler` record nothing; the use cases record their output.
- Ports have a fake Layer for tests and the simulation suite before a live Layer.
- Each guard has its own typed error. There is no global `--force`.

## Invariants and where they are enforced

| Invariant                   | Service                                          |
| --------------------------- | ------------------------------------------------ |
| 1 One live claim            | `Claims`                                         |
| 2 Acyclic graph             | `Planner`, `Projector`                           |
| 3 Traceable tasks           | `task.planned` schema (requirement + version)    |
| 4 One task, one result      | `TaskRunner`, `Reconciler`                       |
| 5 Append-only, signed       | `EventStore`, `Signer`                           |
| 6 Deterministic replay      | `Projector.verify`, `IdGenerator` as a service   |
| 7 Discarded means frozen    | `ChangeManager`, `Projector`                     |
| 8 Open questions block      | `ProjectState.readyTasks`                        |
| 9 No duplicate side effects | `Outbox`, `Forge` idempotency keys, `Reconciler` |

## Slices (implementation order, after approval)

1. Install, start: platform Layers, RPC server on a Unix socket, CLI.
2. Forge: fake + Gitea `Forge`, `ForgeSetup`.
3. Init: canonical JSON + ed25519 `Signer`, `KeyStore`, `EventStore`, `Projector`, `Projects`.
4. Agent: fake + ACP `AgentRuntime`, `Agents`.
5. Requirement and discussion.
6. Plan and run (walking skeleton on fakes): `Planner`, `Claims`, `Scheduler`, `TaskRunner`, `Outbox`, `RunLog`.
7. Review and merge: `Reconciler`.
8. Change: `ChangeManager`.
9. Crash and upgrade: start-up recovery, seeded simulation of all 9 invariants.

## Open questions

- ADR-9a to 9c (own ref, one file per event, explicit deletes). Blocks the `EventStore` Layer, not its interface.
- Task states: this code uses `planned, claimed, running, in_review, verified, done, failed, discarded`, with `ready` derived. Confirm against the design-doc diagram.
- Key model: Phase 1 uses one key per daemon behind `KeyStore`. Phase 2 can change it without callers changing.
- `CompiledRequirement` fields are a draft until the decomposition evals.
- Which agent first: `claude-agent-acp` or `codex-acp`.
- Does every task get a forge issue, or only tasks a human must see.
