# Overview

Agent OS turns requirements into software. A local daemon holds the state of the work and runs
coding agents on it. The user works through a CLI. A local GUI will call the same RPCs.

## How it fits together

```mermaid
flowchart LR
  CLI[agent-os CLI] -- Effect RPC, Unix socket --> D[Daemon]
  D --> DB[(~/.agent-os/agent-os.sqlite)]
  D -- ACP over stdio --> A[Coding agent]
  D -- HTTP + git --> F[Forge: Gitea]
```

- The **daemon** owns all Core state: requirements, tasks, questions, agents, projects. See [state.md](state.md).
- The **forge** (Gitea) holds code and PRs only. It runs as a daemon-managed local binary or is the user's own. See [forge.md](forge.md).
- The **CLI** is thin: it parses a command, calls one RPC, prints the answer and the next step.
- A **coding agent** is any program that speaks ACP. See [agents.md](agents.md).

## Packages

| Package                  | Holds                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `@agent-os/domain`       | IDs, models, the change schemas, domain errors. Pure `effect/Schema`.               |
| `@agent-os/protocol`     | `DaemonRpcs`: the local API (`effect/rpc`), grouped by feature.                     |
| `@agent-os/daemon`       | One folder per feature (below). Layout rules: [folder-layout.md](folder-layout.md). |
| `@agent-os/gitea-client` | Typed Gitea client, generated from Gitea's OpenAPI file.                            |
| `apps/cli`               | The `agent-os` binary.                                                              |

## User journey

| #   | Step                 | Command                                                        | Doc                                |
| --- | -------------------- | -------------------------------------------------------------- | ---------------------------------- |
| 1   | Install, check tools | one binary `agent-os`; `agent-os doctor`                       | here                               |
| 2   | Start the daemon     | `agent-os open`, `setup`, `daemon start`, `status`, `stop`     | here                               |
| 3   | Connect a forge      | `agent-os forge setup` (managed local Gitea)                   | [forge.md](forge.md)               |
| 4   | Init a project       | `agent-os init` in a git repo                                  | [projects.md](projects.md)         |
| 5   | Connect an agent     | `agent-os agent add claude` (ACP handshake)                    | [agents.md](agents.md)             |
| 6   | Give a requirement   | `agent-os req add`, `req chat`, `req lock`                     | [requirements.md](requirements.md) |
| 7   | Plan it              | `agent-os req plan <id>`, `agent-os tasks`                     | [planning.md](planning.md)         |
| 8   | Tasks run            | on their own; `agent-os scheduler`, `logs`, `settings`         | [execution.md](execution.md)       |
| 9   | Review and merge     | on their own; PRs in the forge                                 | [review.md](review.md)             |
| 10  | Change a requirement | `agent-os req change <id>`, `req cancel <id>`                  | [requirements.md](requirements.md) |
| 11  | Remove Agent OS      | `agent-os uninstall` (`--remove-forge` deletes the forge data) | [handbook.md](handbook.md)         |

## Modules and services

One folder per module in `packages/daemon/src`. Each has a `README.md` with its purpose and
disk writes.

| Module      | Services                                                 | Kind                                        |
| ----------- | -------------------------------------------------------- | ------------------------------------------- |
| device      | `Home`, `DeviceGuard`, `DeviceIdentity`                  | infra                                       |
| alerts      | `DesktopAlerts`, `DesktopNotifier`                       | use case; port (`osascript`, `notify-send`) |
| ids         | `IdGenerator`                                            | infra                                       |
| lifecycle   | `Lifecycle`, `DaemonProcess`, `GuiLauncher`, `ToolProbe` | infra                                       |
| log         | `DaemonLog`                                              | infra (`daemon.log`)                        |
| rpc         | `DaemonClient` and its transports                        | port (Unix socket; WebSocket later)         |
| secrets     | `SecretStore`                                            | infra (device-only secrets)                 |
| settings    | `Settings`                                               | infra (device settings)                     |
| forge       | `ForgeConnector`                                         | use case                                    |
| forge       | `ForgeConnectionStore`                                   | infra (`forge` row and token)               |
| forge       | `ForgeHealthCheck`, `LocalForge`                         | ports (Gitea HTTP API, local binary)        |
| forge       | `ForgeApi`                                               | port (Gitea; a fake for tests)              |
| git         | `Git`                                                    | port (git CLI)                              |
| state       | `ProjectStateStore`                                      | infra (one SQLite file)                     |
| project     | `Projects`, `ProjectRegistry`                            | use case, infra (`projects` table)          |
| project     | `CommandsOfProjects`                                     | use case (confirmed install and checks)     |
| agent       | `Agents`                                                 | use case                                    |
| agent       | `AgentRuntime`                                           | port (ACP)                                  |
| requirement | `Requirements`, `Discussions`                            | use case                                    |
| requirement | `RequirementRefinement`                                  | use case (through an agent)                 |
| planning    | `Planning`                                               | use case                                    |
| planning    | `Planner`                                                | domain service (through an agent)           |
| execution   | `Scheduler`, `TaskRunner`                                | use case                                    |
| execution   | `TaskWorktrees`                                          | infra (git worktrees)                       |
| agent       | `RunLog`                                                 | infra (JSONL run logs)                      |
| permission  | `Permissions`                                            | use case (tool calls, autonomy)             |
| spending    | `Spending`                                               | use case (what the agents cost)             |
| uninstall   | `Uninstaller`                                            | use case (`agent-os uninstall`)             |

Rules:

- Every state change goes through `ProjectStateStore.applyChange`: tables and `history` in one transaction.
- A live Layer holds only what a use case calls today: no stubs for later work.
- `Planner` writes nothing. The `Planning` use case stores its output.
- A port has a fake Layer for tests.
- Each guard has its own typed error. There is no global `--force`.
- The RPC edge maps each error to `ApiError` with `code` = the error tag. The CLI prints the next step for each code.

## RPC and CLI

Every use case is one RPC in `DaemonRpcs`. A CLI command is one file in `apps/cli/src/commands`.

| Area           | CLI                                                                  | RPC                                                                                                        |
| -------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Daemon         | `daemon start`, `daemon stop`, `daemon restart`, `status`, `doctor`  | `daemon.status`, `daemon.shutdown`, `daemon.restartInNewProcess`, `daemon.doctor`                          |
| Computer setup | (GUI only)                                                           | `computerSetup.watch`, `computerSetup.install`, `computerSetup.stopInstall`                                |
| Forge          | `forge setup`, `forge status`, `forge disconnect`                    | `forge.setup`, `forge.status`, `forge.disconnect`                                                          |
| Projects       | `init`, `projects`, `projects forget`                                | `project.init`, `project.list`, `project.forget`, `project.commands`, `project.confirmCommands` (GUI only) |
| Agents         | `agent add`, `agent list`, `agent remove`                            | `agent.add`, `agent.list`, `agent.remove`                                                                  |
| Requirements   | `req add`, `req chat`, `req log`, `req lock`, `req list`, `req show` | `requirement.add`, `.chat`, `.messages`, `.lock`, `.list`, `.get`                                          |
| Questions      | `discuss`, `discuss answer`                                          | `discussion.list`, `discussion.answer`                                                                     |
| Spending       | (GUI only)                                                           | `spending.overview`, `spending.ofProject`                                                                  |
| Planning       | `req plan <id>`, `tasks`                                             | `requirement.plan`, `task.list`                                                                            |

`doctor` and `setup` run without the daemon: they check tools and make the home folder.

## First-time setup

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  U->>CLI: agent-os doctor
  CLI->>S: ToolProbe.find git, claude-agent-acp, codex-acp
  U->>CLI: agent-os setup
  CLI-->>U: Agent OS will create ~/.agent-os. Continue? y/N
  CLI->>S: DeviceGuard.setup: folder mode 0700 and marker
  U->>CLI: agent-os daemon start
  CLI->>S: DaemonProcess.start: DeviceGuard.ensureReady, else HomeNotSetUp
  Note over CLI,S: spawns agent-os daemon run detached, waits for the socket
  S->>S: Lifecycle.acquire, Home, DeviceIdentity, RPC server
  U->>CLI: agent-os forge setup
  CLI->>D: forge.setup (see forge.md)
  U->>CLI: agent-os init
  CLI->>D: project.init (see projects.md)
  U->>CLI: agent-os agent add claude
  CLI->>D: agent.add (see agents.md)
```

## Daemon start and stop

On `daemon start`, the daemon:

1. Takes the process lock and removes a stale socket and pid file (`Lifecycle.acquire`).
2. Opens `~/.agent-os/agent-os.sqlite`. If a migration is due, it first copies the file to `agent-os.sqlite.before-<version>`, then migrates. It refuses a file that a newer agent-os migrated (`DatabaseFromNewerAgentOs`).
3. Saves the project ID in the git refs of each project's repo, and removes the git remote `agent-os`
   of an older version ([projects.md](projects.md#why-no-git-remote)).
4. Gives back the tasks that a crashed daemon left, then starts the scheduler
   ([execution.md](execution.md#start-after-a-crash)).
5. Starts the managed Gitea if it is stopped, and checks the forge, in the background (`ForgeConnector.startConnectedForge`). A problem is logged and shown by `forge status`. The daemon keeps running.
6. Serves RPC on `~/.agent-os/daemon.sock`.

`daemon stop` calls `daemon.shutdown`. The daemon removes its pid file and socket and exits. A managed
Gitea keeps running, so other tools can use it. `daemon restart` is stop, then start. A command that
calls the daemon restarts a daemon of another version first (see the handbook, step 3).

## Device guard

The daemon never changes the user's real home without consent. Interface: `DeviceGuard` in `device/`.

1. `Home` only computes paths. It never creates or writes anything.
2. Only setup makes the home folder, after a yes: at the prompt of `agent-os setup`, `--yes`, or a click on "Create the folder" in a GUI page that signed in with a one-time code (`daemon run --setup`, D7). With no TTY and no `--yes`, `agent-os setup` refuses. A folder that is not ours is adopted only after its own yes: the adopt prompt, `--yes --adopt`, or "Use this folder" on a GUI page that lists what is in it. Before the yes, a setup daemon writes only its socket and pid lock, in a private temp folder (`agent-os-setup-<uid>`, mode 0700). Agent OS writes nowhere outside the home folder ([setup.md](setup.md)).
3. Setup writes a marker file `.agent-os-home`. A non-empty folder without the marker is not ours: setup refuses unless the user confirms to adopt it.
4. `daemon start` calls `DeviceGuard.ensureReady` first.
5. Every write calls `DeviceGuard.allowWrite(path)`. Only the home folder is allowed, following symlinks. Agent OS writes no file of its own in a repo clone. Git itself writes the refs under `refs/agent-os/`.
6. Tests never touch the real home: `bun test` preloads a temp `AGENT_OS_HOME`, and setup refuses the real `$HOME/.agent-os` under `bun test`.

## Invariants

| #   | Invariant                 | Enforced by                                                                 |
| --- | ------------------------- | --------------------------------------------------------------------------- |
| 1   | One live claim            | `ProjectStateStore.claim`                                                   |
| 2   | Acyclic graph             | `TaskGraph.deriveDependenciesAndConflicts`, `ProjectStateStore.applyChange` |
| 3   | Traceable tasks           | `task.planned` names a requirement and version                              |
| 4   | One task, one result      | one branch and one PR per task                                              |
| 5   | History kept              | `history` table: append-only triggers                                       |
| 6   | Deterministic             | `IdGenerator` and `Clock` are services; tests use seeds and `TestClock`     |
| 7   | Discarded means frozen    | final statuses refuse all changes but a user's retry and `pr.closed`        |
| 8   | Open questions block      | `ProjectStateStore.readyTasks`                                              |
| 9   | No duplicate side effects | look for a PR on the task branch before opening one                         |

Invariants 1, 4, 8 and 9 apply to task runs, which are not built yet: see [plans/](plans/README.md).
