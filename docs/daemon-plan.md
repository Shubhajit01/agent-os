# Daemon plan: user journey, modules, services

Status: slices 1, 2 and 3 part 1 are live. Slice 3 part 2 (Core state) is designed in
[core-state.md](core-state.md) (owner decision, 2026-12-15): the daemon owns Core state in a
plain SQLite tables in one file, `~/.agent-os/agent-os.sqlite`; the forge holds code and PRs only.
The owner approves the interfaces before any Layer is written. Slice 4 (agents):
[slice4-agents.md](slice4-agents.md); agent drivers (ACP or vendor SDK):
[agent-drivers.md](agent-drivers.md).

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

In every flow, a write goes through `ProjectStateStore.apply`: one SQLite transaction that checks the
change against the current rows, updates the tables and appends one `history` row
([core-state.md](core-state.md)). The flows show it as one step.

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
  D->>S: Projects.init: Git.repoRoot, IdGenerator, ProjectRegistry.save
  D->>S: ForgeApi.getRepo, createRepo, Git.addRemote, Git.push
  Note over D,S: details in "Slice 3 part 1: init a project"
  D-->>CLI: ProjectSummary prj_ id
  U->>CLI: agent-os agent add claude
  CLI->>D: agent.add name claude
  D->>S: Agents.add: preset claude-agent-acp, AgentRuntime.handshake, insert row
  Note over D,S: details in slice4-agents.md
  D-->>CLI: Agent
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
  S->>S: ProjectStateStore.apply requirement.created
  D-->>CLI: Requirement req_ id, status draft
  CLI-->>U: Added req_..., compiling
  Note over BG: runs after the reply
  BG->>S: RequirementCompiler.compile via AgentRuntime
  alt not clear
    BG->>S: Discussions.open, ProjectStateStore.apply discussion.opened
    Note over U: status blocked, see flow 4
  else clear
    BG->>S: ProjectStateStore.apply requirement.compiled
    BG->>S: Planner.plan, ProjectStateStore.apply task.planned per task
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
  D->>S: ProjectStateStore.requirements
  D-->>CLI: id, text, status, version per requirement
  CLI-->>U: table of requirements
  U->>CLI: agent-os req show req_...
  CLI->>D: requirement.get project, requirement
  D->>S: ProjectStateStore.requirement
  D->>S: ProjectStateStore.tasks, filter by requirement
  D->>S: ProjectStateStore.openDiscussions, filter by requirement
  D->>S: task rows carry pr_number, pr_url
  D-->>CLI: RequirementDetail
  CLI-->>U: status, progress done of total, open questions, tasks with PR links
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
  D->>S: ProjectStateStore.openDiscussions
  D-->>CLI: question, requirement, blocked tasks
  U->>CLI: agent-os discuss answer dsc_... "Use magic links"
  CLI->>D: discussion.answer project, discussion, answer
  D->>S: Discussions.answer
  S->>S: ProjectStateStore.apply discussion.resolved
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
  BG->>S: ProjectStateStore.readyTasks
  BG->>S: ProjectStateStore.claim (task.claimed, attempts + 1)
  BG->>S: TaskRunner.run on agent-os/<task>: Git.addWorktree, AgentRuntime.open
  BG->>S: RunLog.write per agent update
  U->>CLI: agent-os tasks
  CLI->>D: task.list project
  D->>S: ProjectStateStore.tasks
  D-->>CLI: id, title, status, attempt
  U->>CLI: agent-os logs tsk_...
  CLI->>D: task.logs project, task
  D->>S: RunLog.follow task, attempt
  D-->>CLI: stream of RunLogLine
  CLI-->>U: live agent output
  BG->>S: ProjectStateStore.apply task.verified
  BG->>S: Reconciler: findPullRequestByBranch, openPullRequest if none, apply pr.linked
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
  S->>S: ForgeApi.getPullRequest for in_review tasks
  S->>S: Git.isAncestor merge commit, default branch
  S->>S: ProjectStateStore.apply task.done merged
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
  S->>S: ProjectStateStore.apply requirement.revised, version + 1
  D-->>CLI: Requirement, new version
  BG->>S: ChangeManager.replaceSubtree
  S->>S: ProjectStateStore.transaction: task.discarded per unfinished task
  Note over S: discarded tasks never change again, done work is kept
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
  S->>S: ProjectStateStore opens ~/.agent-os/agent-os.sqlite, copies it, then migrates if needed
  S->>S: ForgeConnector.ensureOnStart, starts the managed Gitea if stopped
  S->>S: ProjectStateStore.expireStale, applies task.released
  S->>S: Reconciler.reconcile: PRs for verified tasks, merges
  S->>S: Scheduler.start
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
  S->>S: Scheduler.stop, ProjectStateStore.apply task.released for running tasks
  S->>S: remove pid and socket
  CLI-->>U: Daemon stopped
```

### Task lifecycle

```mermaid
stateDiagram-v2
  [*] --> planned: task.planned
  planned --> claimed: task.claimed
  claimed --> planned: task.released (lease expired)
  claimed --> running: agent started (not a change)
  running --> planned: task.released (attempt gave up)
  running --> verified: task.verified
  verified --> in_review: pr.linked
  running --> done: task.done no-change
  running --> failed: task.failed
  in_review --> done: task.done merged
  planned --> discarded: task.discarded
  claimed --> discarded: task.discarded
  running --> discarded: task.discarded
  verified --> discarded: task.discarded
  in_review --> discarded: task.discarded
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
in `device/`.

1. `Home` only computes paths. It never creates or writes anything.
2. Only `agent-os setup` makes the home folder, after a yes at a prompt or `--yes`.
   With no TTY and no `--yes`, it refuses.
3. Setup writes a marker file `.agent-os-home`. A non-empty folder without the marker is not
   ours: setup refuses unless the user confirms to adopt it.
4. `daemon start` calls `DeviceGuard.ensureReady` first.
5. Every write calls `DeviceGuard.allowWrite(path)`: only the home folder is allowed,
   following symlinks. Agent OS writes nothing in a repo clone (git itself adds the
   `agent-os` remote). Listing projects is one readdir of `projects/`; a record whose repo
   folder is gone means the repo was moved or deleted.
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
| `ForgeConnection` | `forge` table of `~/.agent-os/agent-os.sqlite`               | home 0700  | `ForgeConnectionStore`         |
| Token             | OS secret manager: service `agent-os`, account `forge/gitea` | OS         | `SecretStore`                  |
| Token (fallback)  | `~/.agent-os/secrets/forge/gitea`, only if the user agreed   | 0600, 0700 | `SecretStore`                  |
| Local Gitea data  | `~/.agent-os/forge/gitea/` (bind mount)                      | 0700       | Docker; folder via DeviceGuard |

### Secrets and credentials (owner's rule: follow good practice)

- Default store: the OS secret manager through `Bun.secrets` (macOS Keychain, libsecret on
  Linux, Windows Credential Manager). Layer `SecretStoreKeychain`.
- Fallback: a 0600 file per key (`SecretStoreFile`), only on a device with no OS secret
  manager, and only when the user agrees at `agent-os setup` (prompt, or `--file-secrets`).
  The choice is saved in the `file_secrets_consent` table. The daemon never falls back on its
  own: without consent it fails with `SecretStoreUnavailable` and the CLI says what to do.
- Every secret is `Redacted` in every type, so logs and errors print `<redacted>`.
- A secret never goes into the Core state, logs, the `forge` row, the forge, a plain CLI flag, or a
  command argument (the local token is read from `docker exec` stdout).
- Least privilege: tokens get only `write:repository`, `read:user`.
- HTTP calls keep `Authorization` in Effect's redacted header names.
- `forge disconnect` removes the token from the store.

### Services

| Service                | Interface                                          | Live Layer (after approval)                                          |
| ---------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| `SecretStore`          | `backend`, `set`, `get`, `remove` by `SecretKey`   | `SecretStoreKeychain` (`Bun.secrets`); fallback `SecretStoreFile`    |
| `ForgeConnectionStore` | `get`, `save`, `remove` (connection + token)       | `ForgeConnectionStoreSqlite`: `forge` table + `SecretStore`          |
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
  S->>S: SecretStore.set forge/gitea in the OS secret manager, then write the forge row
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
  FS->>S: ForgeConnectionStore.remove: delete the forge row, then SecretStore.remove forge/gitea from the OS secret manager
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
    CLI->>S: write the file_secrets_consent row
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

## Slice 3 part 1: init a project

Goal: in a git repo, `agent-os init` registers the repo as a project on this device and
connects it to the forge: the forge has a repo with the same commits, and the local repo has a
git remote to it. Later slices open PRs there (no issues: see core-state.md).

Not in this part: the Core state. That is part 2 ([core-state.md](core-state.md)). It adds no
step to init. A later PR moves the project record out of the clone (core-state.md, "Init
changes").

### What the user does

| Command                             | RPC              | What happens                                                                   |
| ----------------------------------- | ---------------- | ------------------------------------------------------------------------------ |
| `agent-os init`                     | `project.init`   | New forge repo named after the folder, remote `agent-os`, push current branch. |
| `agent-os init --name <name>`       | `project.init`   | Same, with another project and repo name.                                      |
| `agent-os init --forge-repo <name>` | `project.init`   | Use a forge repo that exists (owned by the token user). Push is never forced.  |
| `agent-os init --yes`               | `project.init`   | For scripts: if the name is taken, take the suggested free name, no prompt.    |
| `agent-os init` again               | `project.init`   | Finished: shows the project. Stopped half way: goes on from where it stopped.  |
| `agent-os projects`                 | `project.list`   | ID, name, path, forge repo, status (`missing` if the repo moved).              |
| `agent-os projects forget <id>`     | `project.forget` | Deletes the project record and its Core state. The repo and forge repo stay.   |

`init` works from any folder in the repo. It needs a connected forge (`agent-os forge setup`)
and at least one commit on a branch.

If the forge repo name is taken (owner's decision): the CLI asks for another name and shows a
free one as the default, such as `Forge repo agent-os/app exists. Name for the new repo
[app-2]:`. Enter takes the suggestion. With no terminal (a script), init fails and prints the
command to run: `agent-os init --name app-2`, or `--yes` to take the suggestion, or
`--forge-repo app` to use the existing repo. Nothing is written before the name is free.

### Where data lives

| Data           | Place                                                                           | Written by                   |
| -------------- | ------------------------------------------------------------------------------- | ---------------------------- |
| Project record | `~/.agent-os/projects/<prj_id>.json`: ID, repo path, name, forge repo, progress | `ProjectRegistry`            |
| Git remote     | `agent-os` in `<repo>/.git/config`, URL with no credentials                     | `Git.addRemote` (git itself) |
| Forge repo     | `<token user>/<name>` on the forge, private                                     | `ForgeApi.createRepo`        |
| Token          | unchanged: OS secret manager (slice 2)                                          | not written by init          |

Nothing is in the repo clone. A repo finds its record by its path, or, if the clone moved, by
the URL of its `agent-os` remote (the record then gets the new path). `projects forget` deletes
the record and the project's Core state rows in one transaction, so `init` again makes a new ID; `--forge-repo <name>` reuses the forge repo. The
Core state is in `~/.agent-os/agent-os.sqlite`. A second device gets the project through the
Phase 2 server.

### Secrets

- The token is never in the remote URL, `.git/config`, a command argument or the project record.
- `Git.push` gets `GitHttpAuth` from `ForgeApi.gitAuth` for one call. The git Layer gives it
  to git in environment variables (`GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0=http.extraHeader`),
  which only the same OS user can read, and only while git runs.
- Errors and logs show `<redacted>` (the password is `Redacted`).

### Services

| Service           | Interface (this PR)                                                     | Live Layer (after approval)                      |
| ----------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| `Projects`        | `init`, `get`, `list`, `forget`                                         | `ProjectsLive`: use case over the services below |
| `ProjectRegistry` | `save`, `delete`, `list`                                                | `ProjectRegistrySqlite`: `projects` table        |
| `Git`             | new: `repoRoot`, `currentBranch`, `remoteUrl`, `addRemote`; `push` auth | `GitCli`: `git` via Effect `ChildProcessSpawner` |
| `ForgeApi`        | new: `getRepo`, `createRepo`, `gitAuth` (was `ensureRepo`)              | `GiteaForgeApi`: `@agent-os/gitea-client`        |
| `DeviceGuard`     | unchanged: `allowWrite`                                                 | done (slice 1)                                   |
| `IdGenerator`     | unchanged: `make("project")`                                            | done (slice 1)                                   |

Gitea calls to add to the `@agent-os/gitea-client` allowlist (`OPERATIONS`): `repoGet`,
`createCurrentUserRepo`. Both are in Gitea 1.26.4.

Errors (`project/Errors.ts`, plus the ones of the services it calls): `NotAGitRepo`,
`NoCommits`, `DetachedHead`, `ForgeRepoNameTaken`, `GitRemoteTaken`, `ProjectAlreadyInitialized`,
`StateError` (`state/`);
`PushRejected` (`git/`). The RPC edge maps each to `ApiError` with `code` = the tag, and the
CLI prints the next step, as for the forge.

### Flow 3a. Init a new project

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant P as Projects
  participant S as Services
  participant F as Forge
  U->>CLI: agent-os init, in any folder of the repo
  CLI->>D: project.init path = absolute working folder
  D->>P: Projects.init
  P->>S: Git.repoRoot path
  alt not in a git work tree
    P-->>D: NotAGitRepo
  end
  P->>S: ProjectRegistry.list: record for this repo (by path, or by agent-os remote URL)
  opt record found
    Note over P: go to flow 3b
  end
  P->>S: Git.headCommit, Git.currentBranch
  alt no commit, or HEAD detached
    P-->>D: NoCommits or DetachedHead, nothing written
  end
  P->>S: ForgeConnectionStore.get
  alt no forge
    P-->>D: ForgeNotConnected, nothing written
  end
  P->>F: ForgeApi.getRepo owner/name
  alt exists and no --forge-repo
    loop ForgeApi.getRepo name-2, name-3, ... until one is free
      P->>F: ForgeApi.getRepo
    end
    P-->>D: ForgeRepoNameTaken repo, webUrl, suggested; nothing written
    D-->>CLI: ForgeRepoNameTaken
    alt --yes
      CLI->>D: project.init path, name = suggested
    else terminal
      CLI-->>U: Forge repo owner/name exists. Name for the new repo [suggested]:
      U->>CLI: Enter, or another name
      CLI->>D: project.init path, name
    else no terminal
      CLI-->>U: error, and the command to run with --name, --yes or --forge-repo
    end
    Note over CLI,P: init starts again with the new name; a taken name asks again
  end
  P->>S: IdGenerator.make project
  P->>S: ProjectRegistry.save ~/.agent-os/projects/id.json: id, repo, name, forge owner/name/branch
  opt repo absent
    P->>F: ForgeApi.createRepo name, private, default branch = current branch
  end
  P->>S: ProjectRegistry.save webUrl, cloneUrl
  P->>S: Git.remoteUrl agent-os
  alt remote points somewhere else
    P-->>D: GitRemoteTaken
  else no remote
    P->>S: Git.addRemote agent-os, cloneUrl
  end
  P->>S: ForgeApi.gitAuth
  P->>F: Git.push agent-os, refs/heads/branch, never forced
  alt not a fast-forward
    P-->>D: PushRejected, nothing lost on either side
  end
  P->>S: ProjectRegistry.save pushedAt
  P-->>D: Project
  D-->>CLI: ProjectSummary
  CLI-->>U: Project prj_... at owner/name on the forge. Next: agent-os agent add claude
```

### Flow 3b. Init again (finished, or stopped half way)

Each step saves its result in the project record before the next step, and each step is safe to
do twice. So `init` again finds the record and goes on.

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant P as Projects
  participant S as Services
  participant F as Forge
  U->>CLI: agent-os init, for example after the forge was down
  CLI->>D: project.init path
  D->>P: Projects.init
  P->>S: Git.repoRoot, ProjectRegistry.list: record with this repo path found
  opt none, and the agent-os remote URL matches a record whose repo folder is gone
    P->>S: ProjectRegistry.save with the new repo path (the clone moved)
  end
  alt pushedAt set
    P-->>D: Project as it is
  else not finished
    P->>S: ForgeConnectionStore.get
    P->>F: ForgeApi.getRepo: exists, so use it (the record chose it); absent, so createRepo
    P->>S: Git.remoteUrl, Git.addRemote if absent
    P->>F: ForgeApi.gitAuth, Git.push
    P->>S: ProjectRegistry.save pushedAt
    P-->>D: Project
  end
  D-->>CLI: ProjectSummary
```

`--name` and `--forge-repo` on a project that has a record: if they differ from the record,
init fails with `ProjectAlreadyInitialized` and shows the saved values. It
never renames a project or moves it to another forge repo.

### Flow 3c. List and forget projects

```mermaid
sequenceDiagram
  actor U as User
  participant CLI as agent-os CLI
  participant D as Daemon RPC
  participant P as Projects
  participant S as Services
  U->>CLI: agent-os projects
  CLI->>D: project.list
  D->>P: Projects.list
  P->>S: ProjectRegistry.list: the projects table
  P-->>D: Project per record, status missing when the repo folder is gone
  D-->>CLI: ProjectSummary list
  CLI-->>U: table: id, name, path, forge repo, status
  U->>CLI: agent-os projects forget prj_...
  CLI->>D: project.forget id
  D->>P: Projects.forget
  P->>S: ProjectRegistry.forget id: one transaction, the record and its Core state rows (none: ProjectNotFound)
  D-->>CLI: ok
  CLI-->>U: Forgotten on this device, with its requirements, tasks and history.
```

### Decisions (recommended; the owner confirms)

| #   | Question                       | Recommended                                                                             | Other choice                                      |
| --- | ------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 1   | Git remote name                | `agent-os`: the user's `origin` (for example GitHub) is not touched                     | Use `origin` when it is absent                    |
| 2   | Forge repo name is taken       | DECIDED (owner): ask for a name, suggest a free one; `--yes` and `--name` for scripts   | `--forge-repo <name>` uses the existing repo      |
| 3   | What init pushes               | The current branch only, never forced; it becomes the forge default branch              | All branches and tags                             |
| 4   | Forge repo visibility          | Private                                                                                 | Public, or a flag                                 |
| 5   | Repo with no commit            | Refuse with `NoCommits`                                                                 | Make the forge repo, push later                   |
| 6   | No forge connected             | Refuse with `ForgeNotConnected` before any write                                        | Local-only project, connect later                 |
| 7   | Where the project ID lives now | DECIDED (owner, 2026-12-15): `projects` table (was `projects/<id>.json`); none in clone | `<repo>/.agent-os/project.json` (the first build) |
| 8   | Forge repo owner               | The token user (`agent-os` in managed mode)                                             | An organization, with a flag (later)              |

### Known gap

None now: init writes nothing in the clone, so there is no git exclude for worktrees or
submodules to get wrong.

### PRs after approval (one Layer per PR)

1. `GitCli` (new `Git` calls, push with `GitHttpAuth` in the environment) and tests on a temp
   repo, with a bare repo as the remote.
2. `GiteaForgeApiLive` (`getRepo`, `createRepo`, `gitAuth`), the allowlist and the regenerated
   client, tests with a fake `HttpClient`; a real Gitea test that skips without Docker.
3. `ProjectRegistryLive` and tests (temp home, atomic write, broken links).
4. `ProjectsLive` and tests (fakes for the services above, a crash after each step, then init
   again).
5. RPC: `ProjectHandlersLive`, `ProjectRpcs` joins `DaemonServedRpcs`.
6. CLI: `init`, `projects`, `projects forget`, the next step for each error code.

PRs 1 to 3 do not depend on each other and can go in parallel.

## Packages

| Package              | Holds                                                                 |
| -------------------- | --------------------------------------------------------------------- |
| `@agent-os/domain`   | IDs, models, the change schemas, domain errors. Pure `effect/Schema`. |
| `@agent-os/protocol` | `DaemonRpcs`: the local API (`effect/rpc`), grouped by journey step.  |
| `@agent-os/daemon`   | One folder per module (below); layout in `folder-layout.md`.          |

## Modules and services

| Module      | Service                                   | Kind                         | Journey  | Slice |
| ----------- | ----------------------------------------- | ---------------------------- | -------- | ----- |
| device      | `Home`, `DeviceGuard`, `DeviceIdentity`   | infra                        | 1, 2     | 1     |
| ids         | `IdGenerator`                             | infra                        | all      | 1     |
| lifecycle   | `Lifecycle`, `DaemonProcess`, `ToolProbe` | infra                        | 1, 2, 11 | 1     |
| rpc         | `DaemonClient` (+ transports)             | port (Unix socket, later WS) | all      | 1     |
| secrets     | `SecretStore`                             | infra (device-only secrets)  | 3        | 2     |
| forge       | `ForgeConnector`                          | use case                     | 3        | 2     |
| forge       | `ForgeConnectionStore`                    | infra (`forge` row + token)  | 3        | 2     |
| forge       | `ForgeHealthCheck`                        | port (Gitea HTTP API)        | 3        | 2     |
| forge       | `LocalForgeContainer`                     | port (docker CLI)            | 3        | 2     |
| forge       | `ForgeApi`                                | port (fake, Gitea, GitHub)   | 3, 8, 9  | 2     |
| git         | `Git`                                     | port (git CLI)               | 4, 8     | 3, 6  |
| state       | `ProjectStateStore`                       | infra (one SQLite file)      | all      | 3     |
| project     | `Projects`                                | use case                     | 4        | 3     |
| project     | `ProjectRegistry`                         | infra (`projects` table)     | 4        | 3     |
| agent       | `Agents`                                  | use case                     | 5        | 4     |
| agent       | `AgentRuntime`                            | port (fake, ACP)             | 5, 6, 8  | 4     |
| agent       | `RunLog`                                  | infra (local only)           | 8        | 6     |
| requirement | `Requirements`, `Discussions`             | use case                     | 6, 7, 10 | 5     |
| requirement | `RequirementCompiler`                     | domain service (via agent)   | 6        | 5     |
| planning    | `Planner`                                 | domain service (via agent)   | 8        | 6     |
| planning    | `ChangeManager`                           | use case                     | 10       | 8     |
| execution   | `TaskRunner`, `Scheduler`                 | use case                     | 8        | 6     |
| execution   | `Reconciler`                              | use case                     | 9, 11    | 7     |

Rules:

- Every state change goes through `ProjectStateStore.apply` (tables and `history`: one transaction).
- A live Layer holds only what a current use case calls: no stubs for later slices, nothing for
  Phase 2 ([core-state.md](core-state.md), "Cleanup").
- `Planner` and `RequirementCompiler` write nothing; the use cases apply their output.
- Ports have a fake Layer for tests and the simulation suite before a live Layer.
- Each guard has its own typed error. There is no global `--force`.

## Invariants and where they are enforced

| Invariant                   | Service                                                          |
| --------------------------- | ---------------------------------------------------------------- |
| 1 One live claim            | `ProjectStateStore.claim`                                        |
| 2 Acyclic graph             | `Planner`, `ProjectStateStore.apply`                             |
| 3 Traceable tasks           | `task.planned` schema (requirement + version)                    |
| 4 One task, one result      | `TaskRunner`, `Reconciler`                                       |
| 5 History kept              | `history` (append-only triggers; `ProjectRegistry.forget` only)  |
| 6 Deterministic             | `IdGenerator` and `Clock` as services; no replay                 |
| 7 Discarded means frozen    | `ChangeManager`, `ProjectStateStore.apply` (final statuses)      |
| 8 Open questions block      | `ProjectStateStore.readyTasks`                                   |
| 9 No duplicate side effects | `Reconciler`: `findPullRequestByBranch` before `openPullRequest` |

## Slices (implementation order, after approval)

1. Install, start: platform Layers, RPC server on a Unix socket, CLI.
2. Forge connection: `SecretStore`, `ForgeConnectionStore`, `ForgeHealthCheck`, `LocalForgeContainer`, `ForgeConnector`,
   RPC and CLI. See "Slice 2: forge connection". The `ForgeApi` port (fake + Gitea) comes in the
   slice that first calls it (`getRepo`, `createRepo` in slice 3, PRs in slice 6; no issues).
3. Init. Part 1: `Projects`, `ProjectRegistry`, `Git` (root, remote, push), `ForgeApi` (repo); see
   "Slice 3 part 1: init a project". Part 2: `ProjectStateStore` (plain SQLite tables); see
   [core-state.md](core-state.md).
4. Agent: fake + ACP `AgentRuntime`, `Agents`.
5. Requirement and discussion. See [slice5-requirements.md](slice5-requirements.md).
6. Plan and run (walking skeleton on fakes): `Planner`, `Scheduler`, `TaskRunner`, `RunLog`.
7. Review and merge: `Reconciler`.
8. Change: `ChangeManager`.
9. Crash and upgrade: start-up recovery, seeded simulation of all 9 invariants.

## Open questions

- Decided 2026-12-15 ([core-state.md](core-state.md)): ADR-9a and 9b dropped, 9c kept; no signing in Phase 1; no forge issues.
- Task states: this code uses `planned, claimed, running, in_review, verified, done, failed, discarded`, with `ready` derived. Confirm against the design-doc diagram.
- Phase 2: claim settling between devices, and signing and key model. Decide in Phase 2.
- `CompiledRequirement` fields are a draft until the decomposition evals.
- Which agent first: `claude-agent-acp` or `codex-acp`.
