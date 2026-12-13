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

## User flows

Each chart shows one journey step. Boxes name the service that does the work, so you can
find it in `packages/daemon/src`. Rounded boxes are what the user does. Diamonds are checks.

### Overview: the whole journey

```mermaid
flowchart TD
  A(["1 Install"]) --> B(["2 Start daemon"])
  B --> C(["3 Connect forge"])
  C --> D(["4 Init project"])
  D --> E(["5 Connect agent"])
  E --> F(["6 Give requirement"])
  F --> G{"Clear?"}
  G -- "no" --> H(["7 Answer questions"])
  H --> F2["Compile again"]
  F2 --> G
  G -- "yes" --> I(["8 Watch plan run"])
  I --> J(["9 Review and merge PRs"])
  J --> K{"All tasks done?"}
  K -- "no" --> I
  K -- "yes" --> L(["Requirement done"])
  J -. "user changes mind" .-> M(["10 Change requirement"])
  M --> F2
  B -. "crash or restart" .-> N(["11 Recover"])
  N --> I
```

### 1-2. Install and start the daemon

```mermaid
flowchart TD
  U1(["agent-os doctor"]) --> T["ToolProbe: find git, docker, ACP adapters"]
  T --> T2{"git found?"}
  T2 -- "no" --> X1["Show what is missing, exit 1"]
  T2 -- "yes" --> OK1["Show report"]

  U2(["agent-os daemon start"]) --> H["Home: resolve ~/.agent-os"]
  H --> L{"Lifecycle.acquire: a daemon already answers?"}
  L -- "yes" --> X2["DaemonAlreadyRunning"]
  L -- "no, stale socket or pid" --> CL["Remove stale files"]
  CL --> D["DeviceIdentity: load or make dmn_ id"]
  L -- "no" --> D
  D --> S["Start RPC server on daemon.sock"]
  S --> R["Recovery flow, chart 11"]
  R --> W["Wait for Lifecycle.awaitShutdown"]

  U3(["agent-os status"]) --> RPC1["RPC daemon.status"]
  U4(["agent-os daemon stop"]) --> RPC2["RPC daemon.shutdown"] --> W2["Lifecycle.requestShutdown, remove pid and socket"]
```

### 3. Connect a forge

```mermaid
flowchart TD
  U(["agent-os forge setup"]) --> Q{"URL given?"}
  Q -- "no" --> DK["ForgeSetup: start local Gitea in Docker"]
  Q -- "yes" --> CN["ForgeSetup: connect to that Gitea"]
  DK --> TK["Make access token, store on this device only"]
  CN --> TK
  TK --> P{"Forge reachable?"}
  P -- "no" --> X["ForgeSetupError"]
  P -- "yes" --> OK["forge.status shows it"]
```

### 4. Init a project

```mermaid
flowchart TD
  U(["agent-os init, in a repo"]) --> G{"Git.isRepo?"}
  G -- "no" --> X1["NotAGitRepo"]
  G -- "yes" --> A{"Already has refs/agent-os/state?"}
  A -- "yes" --> X2["ProjectAlreadyInitialized"]
  A -- "no" --> ID["IdGenerator: new prj_ id"]
  ID --> K["KeyStore: active key"]
  K --> M["EventStore.init: write manifest with project id and trusted keys"]
  M --> F["Forge.ensureRepo: link a forge repo"]
  F --> C["Projector.rebuild: make cache.sqlite"]
  C --> OK["Projects.list shows the project"]
```

### 5. Connect an agent

```mermaid
flowchart TD
  U(["agent-os agent add claude"]) --> HS["AgentRuntime.handshake: run adapter, ACP initialize"]
  HS --> Q{"Handshake OK?"}
  Q -- "no" --> X["AgentStartError or AgentProtocolError"]
  Q -- "yes" --> S["Agents.add: store config and protocol version"]
  S --> OK["agent.list shows it"]
```

### 6-7. Give a requirement, answer questions

```mermaid
flowchart TD
  U(["agent-os req add text"]) --> R["Requirements.add"]
  R --> E1["EventLog.record requirement.created"]
  E1 --> C["RequirementCompiler.compile, through the agent"]
  C --> Q{"Result?"}
  Q -- "Ambiguous" --> D["Discussions.open, one per question"]
  D --> E2["EventLog.record discussion.opened"]
  E2 --> O["Outbox: comment on the forge issue"]
  O --> W(["User: agent-os discuss, answers"])
  W --> A["Discussions.answer"]
  A --> E3["EventLog.record discussion.resolved"]
  E3 --> C
  Q -- "Compiled" --> E4["EventLog.record requirement.compiled"]
  E4 --> P["Plan flow, chart 8"]
```

### Every write: how an event is recorded

```mermaid
sequenceDiagram
  participant UC as Use case
  participant EL as EventLog
  participant SG as Signer
  participant ES as EventStore
  participant PJ as Projector
  UC->>EL: record(body, options)
  EL->>EL: fill header, check schema
  EL->>SG: sign(event)
  SG-->>EL: signed event
  EL->>ES: append(signed)
  Note over ES: idempotent: same event again is a no-op
  EL->>PJ: apply(signed)
  Note over PJ: refuses a move that breaks an invariant
  EL-->>UC: signed event
```

### 8. Plan and run

```mermaid
flowchart TD
  CR["requirement.compiled"] --> PL["Planner.plan: task DAG"]
  PL --> CY{"Cycle?"}
  CY -- "yes" --> X["CycleDetected, plan again"]
  CY -- "no" --> TP["EventLog.record task.planned per task"]
  TP --> FI["Outbox: create forge issue per task"]
  FI --> SC["Scheduler.tick"]
  SC --> RD["ProjectState.readyTasks: deps done, no open discussion"]
  RD --> N{"Any ready task?"}
  N -- "no" --> SC
  N -- "yes" --> CL["Claims.claim: lease"]
  CL --> CQ{"Claimed?"}
  CQ -- "already claimed or not claimable" --> SC
  CQ -- "yes" --> WT["Git.addWorktree on agent-os/task/attempt"]
  WT --> AG["AgentRuntime.open, prompt, stream to RunLog"]
  AG --> HB["Claims.heartbeat while it runs"]
  AG --> RS{"Outcome?"}
  RS -- "changes" --> PR["Outbox: open PR"]
  PR --> E1["task.pr.opened"]
  RS -- "no change" --> E2["task.done, no-change record"]
  RS -- "failed" --> E3["task.failed"]
  E1 --> SC
  E2 --> SC
  E3 --> SC
  U(["agent-os logs task"]) -.-> RL["RunLog.follow"]
```

### Task lifecycle

```mermaid
stateDiagram-v2
  [*] --> planned: task.planned
  planned --> claimed: task.claimed
  claimed --> planned: task.released or lease expired
  claimed --> running: attempt.started
  running --> planned: attempt.abandoned
  running --> in_review: task.pr.opened
  running --> done: task.done no-change
  running --> failed: task.failed
  in_review --> verified: task.verified
  verified --> done: task.done merged
  planned --> discarded: subtree.discarded
  claimed --> discarded: subtree.discarded
  running --> discarded: subtree.discarded
  in_review --> discarded: subtree.discarded
  done --> [*]
  failed --> [*]
  discarded --> [*]
  note right of planned
    ready = planned, all deps done,
    no open discussion. Not stored.
  end note
```

### 9. Review and merge

```mermaid
flowchart TD
  U(["User merges PR in the forge"]) --> T["Reconciler: on a timer and on start"]
  T --> F["Forge.getPullRequest for each in_review task"]
  F --> M{"PR state?"}
  M -- "open" --> W["Wait"]
  M -- "closed, not merged" --> FL["task.failed, can plan again"]
  M -- "merged" --> V["task.verified"]
  V --> D["task.done with PR and merge commit"]
  D --> U2["Dependent tasks become ready"]
```

### 10. Change a requirement

```mermaid
flowchart TD
  U(["agent-os req edit"]) --> R["Requirements.revise"]
  R --> E1["requirement.revised, version + 1"]
  E1 --> CM["ChangeManager.replaceSubtree"]
  CM --> W["Collect finished work: commits, files, PRs"]
  W --> E2["subtree.discarded with that record"]
  E2 --> FZ["Old tasks are frozen forever"]
  FZ --> C["Compile flow, chart 6-7"]
  C --> P["Planner.plan with finished work as context"]
```

### 11. Restart or crash recovery

```mermaid
flowchart TD
  S["Daemon starts"] --> V["Projector.verify: cache equals fresh replay?"]
  V -- "no" --> RB["Projector.rebuild"]
  V -- "yes" --> SY
  RB --> SY["EventStore.sync: push local events, fetch remote"]
  SY --> EX["Claims.expireStale: attempt.abandoned for dead leases"]
  EX --> RC["Reconciler.reconcile"]
  RC --> AD{"PR on forge that the log does not know?"}
  AD -- "yes" --> AE["Find by branch name, record task.pr.opened"]
  AD -- "no" --> OB
  AE --> OB["Outbox.drain: send pending forge calls"]
  OB --> SC["Scheduler.start"]
```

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
