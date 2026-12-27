# Forge connection

The user connects this device to a forge. The token stays on this device only, and the daemon can
show at any time that it reaches the forge and that the token works. One forge per device; Gitea only.

## What the user does

| Command                                          | RPC                             | What happens                                                                    |
| ------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------- |
| `agent-os forge setup`                           | `forge.setup`                   | Managed mode: Agent OS runs Gitea in Docker and makes the token.                |
| `agent-os forge setup --url <url>`               | `forge.setup`                   | External mode: the CLI asks for the token (hidden input).                       |
| `agent-os forge setup --url <url> --token-stdin` | `forge.setup`                   | Same, for scripts: `echo $T \| agent-os forge setup ...`.                       |
| `agent-os forge status`                          | `forge.status`                  | Saved connection, container state, live check.                                  |
| `agent-os forge disconnect`                      | `forge.disconnect`              | Forgets the connection and token. Managed mode: stops Gitea and keeps its data. |
| `agent-os status`                                | `daemon.status`, `forge.status` | Adds one forge line to the daemon status.                                       |

The token is never a plain flag value, so it is not in the shell history or `ps`.

## Where data lives

| Data              | Place                                                        | Mode       | Written by                     |
| ----------------- | ------------------------------------------------------------ | ---------- | ------------------------------ |
| `ForgeConnection` | `forge` table of `~/.agent-os/agent-os.sqlite`               | home 0700  | `ForgeConnectionStore`         |
| Token             | OS secret manager: service `agent-os`, account `forge/gitea` | OS         | `SecretStore`                  |
| Token (fallback)  | `~/.agent-os/secrets/forge/gitea`, only if the user agreed   | 0600, 0700 | `SecretStore`                  |
| Local Gitea data  | `~/.agent-os/forge/gitea/` (bind mount)                      | 0700       | Docker; folder via DeviceGuard |

## Secrets and credentials

- Default store: the OS secret manager through `Bun.secrets` (macOS Keychain, libsecret on
  Linux, Windows Credential Manager). Layer `SecretStoreKeychain`.
- Fallback: a 0600 file per key (`SecretStoreFile`), only on a device with no OS secret
  manager, and only when the user agrees at `agent-os setup` (prompt, or `--file-secrets`).
  The choice is saved in the `file_secrets_consent` table. The daemon never falls back on its
  own: without consent it fails with `SecretStoreUnavailable` and the CLI says what to do.
- Every secret is `Redacted` in every type, so logs and errors print `<redacted>`.
- A secret never goes into the Core state, logs, the `forge` row, the forge, a plain CLI flag, or a
  command argument (the local token is read from `docker exec` stdout).
- Least privilege: tokens get only `write:repository` and `write:user`. Gitea needs `write:user` to make a repo
  (`POST /user/repos`).
- HTTP calls keep `Authorization` in Effect's redacted header names.
- `forge disconnect` removes the token from the store.

## Services

| Service                | Interface                                                | Live Layer                                                           |
| ---------------------- | -------------------------------------------------------- | -------------------------------------------------------------------- |
| `SecretStore`          | `backend`, `set`, `get`, `remove` by `SecretKey`         | `SecretStoreKeychain` (`Bun.secrets`); fallback `SecretStoreFile`    |
| `ForgeConnectionStore` | `get`, `save`, `remove` (connection + token)             | `ForgeConnectionStoreSqlite`: `forge` table + `SecretStore`          |
| `ForgeHealthCheck`     | `check({ provider, url, token })`, never fails           | `ForgeHealthCheckLive`: Effect `HttpClient`                          |
| `LocalForgeContainer`  | `state`, `start`, `issueToken`, `stop`                   | `GiteaLocalForgeContainerLive`: `docker` CLI via ChildProcessSpawner |
| `ForgeConnector`       | `connect`, `status`, `startConnectedForge`, `disconnect` | `ForgeConnectorLive`: uses the four above + `ToolProbe`              |

Errors (`forge/Errors.ts`): `ForgeConnectionStoreError`, `ForgeAlreadyConnected`, `ForgeNotConnected`,
`DockerUnavailable`, `LocalForgeContainerError` (with the failed step), `ForgeUnreachable`,
`ForgeAuthFailed`. The RPC edge maps each to `ApiError` with `code` = the tag; the CLI prints
the next step for each code.

## Set up a managed Gitea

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

## Connect a Gitea the user runs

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

## Check the forge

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

## Disconnect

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

## Choose where secrets are kept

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

## Who starts the managed Gitea

The daemon owns the Gitea container in managed mode. The user runs only `agent-os daemon start`;
there is no `forge start` command.

| Event                          | Managed mode                                                           | External mode                    |
| ------------------------------ | ---------------------------------------------------------------------- | -------------------------------- |
| `forge setup`                  | Makes and starts the container (one time)                              | Checks URL and token             |
| `daemon start`                 | Starts the container if stopped, then checks it                        | Checks the forge only            |
| It stops while the GUI is open | Starts Docker if it stopped, then the container ([setup.md](setup.md)) | Checks it again every 10 seconds |
| `daemon stop`                  | Leaves Gitea running, so other tools can use it                        | Nothing                          |
| `forge disconnect`             | Stops the container, keeps container and data                          | Forgets the connection           |

## Daemon start with a forge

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
  D->>FS: ForgeConnector.startConnectedForge, in the background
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

## Library choices

- Gitea HTTP calls: `@agent-os/gitea-client`, a typed client that `@effect/openapi-generator`
  makes from Gitea's own OpenAPI file for the pinned version, on Effect `HttpClient` and
  `Schema`. Only the operations we call are generated (`packages/gitea-client/scripts/generate.ts`);
  `ForgeApi` uses it for `repoGet` and `createCurrentUserRepo`, and for the PR calls of the `PullRequestSync` (`repoGetPullRequestByBaseHead`, `repoCreatePullRequest`, `repoGetPullRequest`, `repoGetBranch`, `repoGetCombinedStatusByRef`, `repoListPullReviews`, `repoGetPullReviewComments`, `repoMergePullRequest`, `repoUpdatePullRequest`). `gitea-js` was not chosen: its last release
  (January 2025) matches Gitea 1.23, and it is Promise-based, so no Effect errors or Schema.
- Docker: the `docker` CLI through Effect `ChildProcessSpawner`. It follows the user's Docker
  context (Docker Desktop, Colima, OrbStack) with no setup. The other choice is the Engine API
  over `BunHttpClient` on the Docker socket, but the socket path changes with the context.
- Secrets: `Bun.secrets` (built into Bun, no extra dependency). Effect has `Redacted` but no
  OS secret manager service.

The managed Gitea listens on `127.0.0.1:3330`. Its container is named `agent-os-gitea`.
