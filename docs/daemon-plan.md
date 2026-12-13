# Daemon plan: user journey, modules, services

Status: slice 1 is live. Slice 2 (forge connection) has interfaces only. The owner approves
the interfaces before any Layer is written.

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

## User flows by use case

Each flow is one thing a user does. It shows the CLI command, the RPC it calls on the daemon
(`DaemonRpcs` in `packages/protocol`), and the services that do the work
(`packages/daemon/src`). The local GUI will call the same RPCs.

| #   | Use case                      | CLI                                                          | RPC                                                                          |
| --- | ----------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 1   | First-time setup              | `doctor`, `daemon start`, `forge setup`, `init`, `agent add` | `daemon.doctor`, `daemon.status`, `forge.setup`, `project.init`, `agent.add` |
| 2   | Add a requirement             | `req add "<text>"`                                           | `requirement.add`                                                            |
| 3   | List and check requirements   | `req list`, `req show <id>`                                  | `requirement.list`, `requirement.get`                                        |
| 4   | Answer a question             | `discuss`, `discuss answer <id> "<text>"`                    | `discussion.list`, `discussion.answer`                                       |
| 5   | Watch tasks run               | `tasks`, `logs <task>`                                       | `task.list`, `task.logs` (stream)                                            |
| 6   | Review and merge a PR         | merge in the forge, then `req show <id>`                     | none (Reconciler), then `requirement.get`                                    |
| 7   | Change a requirement          | `req edit <id> "<text>"`                                     | `requirement.revise`                                                         |
| 8   | Daily start, or after a crash | `daemon start`, `status`                                     | `daemon.status`                                                              |
| 9   | Stop the daemon               | `daemon stop`                                                | `daemon.shutdown`                                                            |

In every flow, a write goes through `EventLog.record`: check the schema, `Signer.sign`,
`EventStore.append`, `Projector.apply`. The flows show it as one step.

### 1. First-time setup

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  U->>CLI: install binary, run agent-os doctor
  Note over CLI: no home and no daemon yet, so the CLI checks tools itself
  CLI->>S: ToolProbe.find git, docker, claude-agent-acp, codex-acp
  CLI->>S: DeviceGuard.state, DaemonClient.isRunning
  U->>CLI: agent-os setup
  CLI->>S: DeviceGuard.state
  CLI-->>U: Agent OS will create ~/.agent-os. Continue? y/N
  U->>CLI: y, or --yes in scripts
  CLI->>S: DeviceGuard.setup consent: folder mode 0700 and marker
  U->>CLI: agent-os daemon start
  CLI->>S: DaemonProcess.start: DeviceGuard.ensureReady, else HomeNotSetUp
  Note over CLI,S: spawns agent-os daemon run detached, waits for the socket
  CLI->>S: Lifecycle.acquire, Home, DeviceIdentity
  Note over S: makes ~/.agent-os and dmn_ id, starts RPC server
  CLI->>D: daemon.status
  D-->>CLI: version, pid, deviceId
  U->>CLI: agent-os forge setup
  CLI->>D: forge.setup gitea, target Managed
  D->>S: ForgeConnector.connect: LocalForgeContainer.start, issueToken, ForgeHealthCheck.check, ForgeConnectionStore.save
  D-->>CLI: ForgeStatus reachable, authenticated
  Note over CLI,S: details in "Slice 2: forge connection"
  U->>CLI: agent-os init, in a git repo
  CLI->>D: project.init path
  D->>S: Projects.init: Git.isRepo, IdGenerator, KeyStore
  D->>S: EventStore.init manifest, ForgeApi.ensureRepo, Projector.rebuild
  D-->>CLI: ProjectSummary prj_ id
  U->>CLI: agent-os agent add claude
  CLI->>D: agent.add claude-agent-acp
  D->>S: AgentRuntime.handshake, Agents.add
  D-->>CLI: AgentSummary
  CLI-->>U: Ready. Add a requirement next.
```

### 2. Add a requirement

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  participant BG as Background work
  U->>CLI: agent-os req add "Add login with email"
  CLI->>D: requirement.add project, text
  D->>S: Requirements.add
  S->>S: EventLog.record requirement.created
  D-->>CLI: Requirement req_ id, status draft
  CLI-->>U: Added req_..., compiling
  Note over BG: runs after the reply
  BG->>S: RequirementCompiler.compile via AgentRuntime
  alt not clear
    BG->>S: Discussions.open, EventLog.record discussion.opened
    BG->>S: Outbox.enqueue forge comment
    Note over U: status blocked, see flow 4
  else clear
    BG->>S: EventLog.record requirement.compiled
    BG->>S: Planner.plan, EventLog.record task.planned per task
    BG->>S: Outbox.enqueue forge issue per task
    BG->>S: Scheduler.tick, see flow 5
  end
```

### 3. List and check requirements

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  U->>CLI: agent-os req list
  CLI->>D: requirement.list project
  D->>S: ProjectState.requirements
  D-->>CLI: id, text, status, version per requirement
  CLI-->>U: table of requirements
  U->>CLI: agent-os req show req_...
  CLI->>D: requirement.get project, requirement
  D->>S: ProjectState.requirement
  D->>S: ProjectState.tasks, filter by requirement
  D->>S: ProjectState.openDiscussions, filter by requirement
  D->>S: ProjectState.forgeLink per task
  D-->>CLI: RequirementDetail
  CLI-->>U: status, progress done of total, open questions, tasks with issue and PR links
```

### 4. Answer a question

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  participant BG as Background work
  U->>CLI: agent-os discuss
  CLI->>D: discussion.list project
  D->>S: ProjectState.openDiscussions
  D-->>CLI: question, requirement, blocked tasks
  U->>CLI: agent-os discuss answer dsc_... "Use magic links"
  CLI->>D: discussion.answer project, discussion, answer
  D->>S: Discussions.answer
  S->>S: EventLog.record discussion.resolved
  D-->>CLI: Discussion resolved
  BG->>S: RequirementCompiler.compile again, with the answer
  Note over BG: then as flow 2: compile, plan, run
  Note over S: blocked tasks become ready when no open discussion names them
```

### 5. Watch tasks run

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  participant BG as Scheduler loop
  BG->>S: ProjectState.readyTasks
  BG->>S: Claims.claim, EventLog.record task.claimed
  BG->>S: TaskRunner.run: Git.addWorktree, AgentRuntime.open
  BG->>S: RunLog.write per agent update
  U->>CLI: agent-os tasks
  CLI->>D: task.list project
  D->>S: ProjectState.tasks
  D-->>CLI: id, title, status, attempt
  U->>CLI: agent-os logs tsk_...
  CLI->>D: task.logs project, task
  D->>S: RunLog.follow attempt
  D-->>CLI: stream of RunLogLine
  CLI-->>U: live agent output
  BG->>S: Outbox.enqueue open PR, EventLog.record task.pr.opened
  Note over U: task status in_review, see flow 6
```

### 6. Review and merge a PR

```mermaid
sequenceDiagram
  actor U as User
  participant F as Forge web UI
  participant BG as Reconciler timer
  participant S as Services
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  U->>F: review the PR, merge it
  BG->>S: Reconciler.reconcile
  S->>S: ForgeApi.getPullRequest per in_review task
  S->>S: EventLog.record task.verified, task.done merged
  Note over S: tasks that depend on it become ready
  U->>CLI: agent-os req show req_...
  CLI->>D: requirement.get
  D-->>CLI: progress updated, status done when all tasks are done
```

### 7. Change a requirement

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  participant BG as Background work
  U->>CLI: agent-os req edit req_... "Login with email and Google"
  CLI->>D: requirement.revise project, requirement, text
  D->>S: Requirements.revise
  S->>S: EventLog.record requirement.revised, version + 1
  D-->>CLI: Requirement, new version
  BG->>S: ChangeManager.replaceSubtree
  S->>S: collect finished work, EventLog.record subtree.discarded
  Note over S: old unfinished tasks are frozen, done work is kept
  BG->>S: compile and plan again, as flow 2
```

### 8. Daily start, or after a crash

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant S as Services
  participant D as Daemon RPC
  U->>CLI: agent-os daemon start
  CLI->>S: Lifecycle.acquire, removes stale socket and pid
  S->>S: Projector.verify, Projector.rebuild if it differs
  S->>S: ForgeConnector.ensureOnStart, starts the managed Gitea if stopped
  S->>S: EventStore.sync
  S->>S: Claims.expireStale, records attempt.abandoned
  S->>S: Reconciler.reconcile, adopts PRs the log missed
  S->>S: Outbox.drain, Scheduler.start
  U->>CLI: agent-os status
  CLI->>D: daemon.status
  D-->>CLI: running, uptime
```

### 9. Stop the daemon

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant S as Services
  U->>CLI: agent-os daemon stop
  CLI->>D: daemon.shutdown
  D->>S: Lifecycle.requestShutdown
  S->>S: Scheduler.stop, Claims.release running attempts
  S->>S: remove pid and socket
  CLI-->>U: Daemon stopped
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

## Device guard

The daemon never changes the user's real home without consent. Interface: `DeviceGuard`
in `platform/`.

1. `Home` only computes paths. It never creates or writes anything.
2. Only `agent-os setup` makes the home folder, after a yes at a prompt or `--yes`.
   With no TTY and no `--yes`, it refuses.
3. Setup writes a marker file `.agent-os-home`. A non-empty folder without the marker is not
   ours: setup refuses unless the user confirms to adopt it.
4. `daemon start` calls `DeviceGuard.ensureReady` first.
5. Every write calls `DeviceGuard.allowWrite(path)`: only the home folder is allowed,
   following symlinks. `agent-os init` makes `<repo>/.agent-os/` (git-excluded through
   `.git/info/exclude`) and links it as `~/.agent-os/projects/<project>`, so a project's local
   data is writable and the rest of the repo is not. Listing projects is one readdir of
   `projects/`; a broken link means the repo was moved or deleted.
6. Tests never touch the real home: `bun test` preloads a temp `AGENT_OS_HOME`, and setup
   refuses the real `$HOME/.agent-os` under `bun test`.

## Slice 2: forge connection

Goal: the user connects this device to a forge, the token stays on this device only, and the
daemon can show at any time that it can reach the forge and that the token works.
Phase 1: one forge per device, Gitea only.

### What the user does

| Command                                          | RPC                             | What happens                                                                    |
| ------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------- |
| `agent-os forge setup`                           | `forge.setup`                   | Managed mode: Agent OS runs Gitea in Docker and makes the token.                |
| `agent-os forge setup --url <url>`               | `forge.setup`                   | External mode: the CLI asks for the token (hidden input).                       |
| `agent-os forge setup --url <url> --token-stdin` | `forge.setup`                   | Same, for scripts: `echo $T \| agent-os forge setup ...`.                       |
| `agent-os forge status`                          | `forge.status`                  | Saved connection, container state, live check.                                  |
| `agent-os forge disconnect`                      | `forge.disconnect`              | Forgets the connection and token. Managed mode: stops Gitea and keeps its data. |
| `agent-os status`                                | `daemon.status`, `forge.status` | Adds one forge line to the daemon status.                                       |

The token is never a plain flag value, so it is not in the shell history or `ps`.

### Where data lives

| Data              | Place                                                        | Mode       | Written by                     |
| ----------------- | ------------------------------------------------------------ | ---------- | ------------------------------ |
| `ForgeConnection` | `~/.agent-os/forge.json`                                     | 0600       | `ForgeConnectionStore`         |
| Token             | OS secret manager: service `agent-os`, account `forge/gitea` | OS         | `SecretStore`                  |
| Token (fallback)  | `~/.agent-os/secrets/forge/gitea`, only if the user agreed   | 0600, 0700 | `SecretStore`                  |
| Local Gitea data  | `~/.agent-os/forge/gitea/` (bind mount)                      | 0700       | Docker; folder via DeviceGuard |

### Secrets and credentials (owner's rule: follow good practice)

- Default store: the OS secret manager through `Bun.secrets` (macOS Keychain, libsecret on
  Linux, Windows Credential Manager). Layer `SecretStoreKeychain`.
- Fallback: a 0600 file per key (`SecretStoreFile`), only on a device with no OS secret
  manager, and only when the user agrees at `agent-os setup` (prompt, or `--file-secrets`).
  The choice is saved in `~/.agent-os/secret-backend.json`. The daemon never falls back on its
  own: without consent it fails with `SecretStoreUnavailable` and the CLI says what to do.
- Every secret is `Redacted` in every type, so logs and errors print `<redacted>`.
- A secret never goes into events, logs, `forge.json`, the forge, a plain CLI flag, or a
  command argument (the local token is read from `docker exec` stdout).
- Least privilege: tokens get only `write:repository`, `write:issue`, `read:user`.
- HTTP calls keep `Authorization` in Effect's redacted header names.
- `forge disconnect` removes the token from the store.

### Services

| Service                | Interface                                          | Live Layer (after approval)                                          |
| ---------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| `SecretStore`          | `backend`, `set`, `get`, `remove` by `SecretKey`   | `SecretStoreKeychain` (`Bun.secrets`); fallback `SecretStoreFile`    |
| `ForgeConnectionStore` | `get`, `save`, `remove` (connection + token)       | `ForgeConnectionStoreLive`: `forge.json` + `SecretStore`             |
| `ForgeHealthCheck`     | `check({ provider, url, token })`, never fails     | `ForgeHealthCheckLive`: Effect `HttpClient`                          |
| `LocalForgeContainer`  | `state`, `start`, `issueToken`, `stop`             | `GiteaLocalForgeContainerLive`: `docker` CLI via ChildProcessSpawner |
| `ForgeConnector`       | `connect`, `status`, `ensureOnStart`, `disconnect` | `ForgeConnectorLive`: uses the four above + `ToolProbe`              |

Errors (`forge/Errors.ts`): `ForgeConnectionStoreError`, `ForgeAlreadyConnected`, `ForgeNotConnected`,
`DockerUnavailable`, `LocalForgeContainerError` (with the failed step), `ForgeUnreachable`,
`ForgeAuthFailed`. The RPC edge maps each to `ApiError` with `code` = the tag; the CLI prints
the next step for each code.

### Flow 2a. Set up a managed Gitea

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant FS as ForgeConnector
  participant S as Services
  participant G as Gitea container
  U->>CLI: agent-os forge setup
  CLI->>D: forge.setup provider gitea, target Managed
  D->>FS: ForgeConnector.connect
  FS->>S: ForgeConnectionStore.get
  alt saved and External
    FS-->>D: ForgeAlreadyConnected
  end
  FS->>S: ToolProbe.find docker
  alt no docker
    FS-->>D: DockerUnavailable
  end
  FS->>S: LocalForgeContainer.start
  S->>S: DeviceGuard.allowWrite ~/.agent-os/forge/gitea, make folder 0700
  S->>G: docker inspect, then docker run if absent, docker start if stopped
  loop until ready or time limit
    S->>G: ForgeHealthCheck.check url, no token: GET /api/v1/version
  end
  alt saved token
    FS->>S: ForgeHealthCheck.check url, saved token
  end
  opt no saved token, or it does not work
    FS->>S: LocalForgeContainer.issueToken
    S->>G: docker exec gitea admin user create agent-os, if missing
    S->>G: docker exec gitea admin user generate-access-token --raw
    FS->>S: ForgeHealthCheck.check url, new token: GET /api/v1/user
  end
  FS->>S: ForgeConnectionStore.save connection, token
  S->>S: SecretStore.set forge/gitea in the OS secret manager, then write forge.json
  FS-->>D: ForgeStatus
  D-->>CLI: ForgeStatus
  CLI-->>U: Connected to Gitea 1.x at http://127.0.0.1:3330 as agent-os
```

### Flow 2b. Connect a Gitea the user runs

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant FS as ForgeConnector
  participant S as Services
  U->>CLI: agent-os forge setup --url https://git.example.com
  CLI-->>U: Token: (hidden input), or read from stdin with --token-stdin
  CLI->>D: forge.setup provider gitea, target External url, token
  D->>FS: ForgeConnector.connect
  FS->>S: ForgeConnectionStore.get
  alt saved with another URL or mode
    FS-->>D: ForgeAlreadyConnected
  end
  FS->>S: ForgeHealthCheck.check url, token
  alt not reachable
    FS-->>D: ForgeUnreachable, nothing saved
  else token refused
    FS-->>D: ForgeAuthFailed, nothing saved
  end
  FS->>S: ForgeConnectionStore.save
  FS-->>D: ForgeStatus
  D-->>CLI: ForgeStatus
  CLI-->>U: Connected to Gitea at https://git.example.com as alice
```

### Flow 2c. Check the forge

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant FS as ForgeConnector
  participant S as Services
  U->>CLI: agent-os forge status, or agent-os status
  CLI->>D: forge.status
  D->>FS: ForgeConnector.status
  FS->>S: ForgeConnectionStore.get
  alt nothing saved
    FS-->>D: ForgeNotConnected
    CLI-->>U: No forge. Run: agent-os forge setup
  end
  opt mode managed
    FS->>S: LocalForgeContainer.state
  end
  FS->>S: ForgeHealthCheck.check url, token
  FS-->>D: ForgeStatus connection, health, container
  D-->>CLI: ForgeStatus
  CLI-->>U: url, user, reachable, authenticated, container state, problem if any
```

Status is read-only: it never starts the container. If the container is stopped, it says so
and tells the user to run `agent-os forge setup` again.

### Flow 2d. Disconnect

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant FS as ForgeConnector
  participant S as Services
  U->>CLI: agent-os forge disconnect
  CLI->>D: forge.disconnect
  D->>FS: ForgeConnector.disconnect
  FS->>S: ForgeConnectionStore.get, else ForgeNotConnected
  FS->>S: ForgeConnectionStore.remove: delete forge.json, then SecretStore.remove forge/gitea from the OS secret manager
  opt mode managed
    FS->>S: LocalForgeContainer.stop: docker stop agent-os-gitea
  end
  D-->>CLI: ok
  CLI-->>U: Disconnected. Gitea data is kept in ~/.agent-os/forge/gitea
```

### Flow 2e. Choose where secrets are kept

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant S as Services
  U->>CLI: agent-os setup, or agent-os daemon start
  CLI->>S: SecretStoreKeychain: write, read, delete a test entry
  alt the OS secret manager answers
    Note over S: backend keychain, nothing to ask
  else no OS secret manager, such as Linux without libsecret
    CLI-->>U: No OS secret manager. Keep tokens in 0600 files in ~/.agent-os/secrets? y/N
    U->>CLI: y, or --file-secrets in scripts
    CLI->>S: DeviceGuard.allowWrite, write secret-backend.json with the consent
    Note over S: backend file
  end
  Note over S: daemon start reads the choice. No consent and no keychain: SecretStoreUnavailable
```

### Who starts the managed Gitea

The daemon owns the Gitea container in managed mode. The user runs only `agent-os daemon start`;
there is no `forge start` command.

| Event              | Managed mode                                    | External mode          |
| ------------------ | ----------------------------------------------- | ---------------------- |
| `forge setup`      | Makes and starts the container (one time)       | Checks URL and token   |
| `daemon start`     | Starts the container if stopped, then checks it | Checks the forge only  |
| `daemon stop`      | Leaves Gitea running, so other tools can use it | Nothing                |
| `forge disconnect` | Stops the container, keeps container and data   | Forgets the connection |

### Flow 2f. Daemon start with a forge

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon
  participant FS as ForgeConnector
  participant S as Services
  participant G as Gitea container
  U->>CLI: agent-os daemon start, for example after a reboot
  CLI->>D: spawn daemon run, wait for the socket
  D->>S: DeviceGuard.ensureReady, platform Layers, RPC server
  D->>FS: ForgeConnector.ensureOnStart, in the background
  FS->>S: ForgeConnectionStore.get
  alt nothing saved
    Note over FS: nothing to do
  else mode managed
    FS->>S: LocalForgeContainer.state
    opt stopped or absent
      FS->>S: LocalForgeContainer.start
      S->>G: docker start agent-os-gitea, or docker run with the kept data
    end
    FS->>S: ForgeHealthCheck.check url, token
  else mode external
    FS->>S: ForgeHealthCheck.check url, token
  end
  Note over FS: a problem is logged and shown by forge status; the daemon keeps running
  U->>CLI: agent-os status
  CLI->>D: daemon.status, forge.status
  CLI-->>U: daemon running, forge reachable and authenticated
```

### Library choices

- Gitea HTTP calls: `@agent-os/gitea-client`, a typed client that `@effect/openapi-generator`
  makes from Gitea's own OpenAPI file for the pinned version, on Effect `HttpClient` and
  `Schema`. Only the operations we call are generated (`packages/gitea-client/scripts/generate.ts`);
  `ForgeApi` adds its operations there later. `gitea-js` was not chosen: its last release
  (January 2025) matches Gitea 1.23, and it is Promise-based, so no Effect errors or Schema.
- Docker: the `docker` CLI through Effect `ChildProcessSpawner`. It follows the user's Docker
  context (Docker Desktop, Colima, OrbStack) with no setup. The other choice is the Engine API
  over `BunHttpClient` on the Docker socket, but the socket path changes with the context.
- Secrets: `Bun.secrets` (built into Bun, no extra dependency). Effect has `Redacted` but no
  OS secret manager service.

### PRs after approval (one Layer per PR)

1. `SecretStoreKeychain` and `SecretStoreFile`, the backend choice, and the consent step in
   `agent-os setup`, with tests (keychain test skips where no secret manager answers).
2. `ForgeConnectionStoreLive` and tests (with a memory `SecretStore`).
3. `ForgeHealthCheckLive` and tests (fake `HttpClient`).
4. `GiteaLocalForgeContainerLive` and tests (fake `ChildProcessSpawner`; a real Docker test that skips
   without Docker).
5. `ForgeConnectorLive` and tests (fakes for the four services above), and the call to
   `ensureOnStart` in daemon start.
6. RPC: `ForgeHandlersLive`; the server serves `DaemonCoreRpcs` and `ForgeRpcs`.
7. CLI: `forge setup`, `forge status`, `forge disconnect`, and the forge line in `status`.

PRs 1 to 4 do not depend on each other and can go in parallel.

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
| platform    | `SecretStore`                                                     | infra (device-only secrets)     | 3        | 2     |
| forge       | `ForgeConnector`                                                  | use case                        | 3        | 2     |
| forge       | `ForgeConnectionStore`                                            | infra (`forge.json` + token)    | 3        | 2     |
| forge       | `ForgeHealthCheck`                                                | port (Gitea HTTP API)           | 3        | 2     |
| forge       | `LocalForgeContainer`                                             | port (docker CLI)               | 3        | 2     |
| forge       | `ForgeApi`                                                        | port (fake, Gitea, GitHub)      | 3, 8, 9  | 2     |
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

| Invariant                   | Service                                             |
| --------------------------- | --------------------------------------------------- |
| 1 One live claim            | `Claims`                                            |
| 2 Acyclic graph             | `Planner`, `Projector`                              |
| 3 Traceable tasks           | `task.planned` schema (requirement + version)       |
| 4 One task, one result      | `TaskRunner`, `Reconciler`                          |
| 5 Append-only, signed       | `EventStore`, `Signer`                              |
| 6 Deterministic replay      | `Projector.verify`, `IdGenerator` as a service      |
| 7 Discarded means frozen    | `ChangeManager`, `Projector`                        |
| 8 Open questions block      | `ProjectState.readyTasks`                           |
| 9 No duplicate side effects | `Outbox`, `ForgeApi` idempotency keys, `Reconciler` |

## Slices (implementation order, after approval)

1. Install, start: platform Layers, RPC server on a Unix socket, CLI.
2. Forge connection: `SecretStore`, `ForgeConnectionStore`, `ForgeHealthCheck`, `LocalForgeContainer`, `ForgeConnector`,
   RPC and CLI. See "Slice 2: forge connection". The `ForgeApi` port (fake + Gitea) comes in the
   slice that first calls it (`ensureRepo` in slice 3, issues and PRs in slice 6).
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
