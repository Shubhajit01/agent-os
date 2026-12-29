# Folder layout

Code is grouped by feature first, then by layer inside the feature. One folder shows a whole
feature: its interfaces, its RPC handlers, its live Layers and its tests. Lint checks the rules
below (see [lint/README.md](../lint/README.md)).

## Packages

| Path                    | Holds                                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `packages/domain`       | IDs, models, event schemas, domain errors. Pure `effect/Schema`. Flat.                                    |
| `packages/protocol`     | The daemon's local API: one file per RPC group, merged in `DaemonRpcs.ts`.                                |
| `packages/daemon`       | The daemon, one folder per feature (below).                                                               |
| `packages/gitea-client` | Generated Gitea API client. Do not edit `src/GiteaClient.ts` by hand.                                     |
| `apps/cli`              | `main.ts` (wiring), `Root.ts`, `commands/<Command>.ts`, `output/`.                                        |
| `apps/gui`              | Browser app: `app/`, `features/`, `ui/` (design system), `components/`, `lib/`.                           |
| `website`               | The marketing page: code in `src/`, files in `assets/`, built into `dist/` by `build.sh`. See its README. |

## Daemon features

`packages/daemon/src/<feature>/`, one per module of [overview.md](overview.md):

| Feature                                                                                              | Holds                                                                                                        |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `device`                                                                                             | `Home`, `DeviceGuard` (consent, write gate), `DeviceIdentity`, `FolderBrowser`                               |
| `ids`                                                                                                | `IdGenerator`                                                                                                |
| `secrets`                                                                                            | `SecretStore` (backends: OS keychain, 0600 files)                                                            |
| `sql`                                                                                                | Schema helpers that map domain models to SQLite rows                                                         |
| `lifecycle`                                                                                          | `Lifecycle` (pid, signals), `DaemonProcess`, `ToolProbe`, core RPC handlers                                  |
| `log`                                                                                                | `DaemonLog` (`daemon.log`), the logger that writes to it, `daemon.logs`                                      |
| `rpc`                                                                                                | `DaemonClient` and the transports (`...UnixSocket`, `...WebSocket`)                                          |
| `main`                                                                                               | Composition root: `PlatformLive`, `serveDaemon`, `runDaemon`                                                 |
| `forge`                                                                                              | `ForgeConnector` and its ports, forge RPC handlers                                                           |
| `spending`                                                                                           | `Spending`: what each agent session used, and the totals                                                     |
| `uninstall`                                                                                          | `Uninstaller`: removes Agent OS from the device (`agent-os uninstall`)                                       |
| `setup`                                                                                              | `SetupInstaller`: installs what the computer needs (git, forge, agents)                                      |
| `gui`                                                                                                | `GuiSignIn` (one-time codes, session tokens), `GuiOrigin`                                                    |
| `chat`                                                                                               | The chat with a project: `ProjectChat`, its tools and store ([plans/project-chat.md](plans/project-chat.md)) |
| `git`, `state`, `project`, `agent`, `requirement`, `planning`, `execution`, `settings`, `permission` | Interfaces; no live Layer yet for some                                                                       |

`src/index.ts` re-exports each feature's `index.ts`. `src/version.ts` is shared.

## Inside a feature

```text
<feature>/
  README.md             purpose, services, slice, disk writes
  index.ts              public API: the only file other features import
  Errors.ts             errors shared inside the feature
  <Service>.ts          interface: Context.Service and its errors. No I/O, no third-party libs.
  <Feature>Handlers.ts  RPC handlers for the feature's RpcGroup. Transport-free.
  <Name>.test.ts        tests sit next to the file they test
  live/
    <Service>Live.ts    live Layer, or <Service><Backend>.ts (Keychain, File, UnixSocket, ...)
    <Feature>Live.ts    wires the feature's live Layers
    fixtures/           test-only helpers (scripts the tests run)
  testing/
    <Service>Fake.ts    fake Layers for tests and the simulation suite
```

## Rules

1. Another feature is imported only through its `index.ts` (`../forge/index.ts`).
2. Files at a feature's root never import `./live/`. Only `live/`, `index.ts`, `main/` and tests
   wire live code.
3. Third-party libraries are imported only in `live/` (behind our interface).
4. A client or server Layer names its transport (`DaemonServerUnixSocket`), not `Live`.
   Handlers stay in their feature and are shared by every transport.
5. Disk writes and `$HOME` reads are allowed only in the modules listed in
   `lint/rules.test.ts` (`APPROVED`). All of them are in `live/`. `state/live/StateDatabaseSqlite.ts`
   also writes, through SQLite, for every `*Sqlite` Layer (lint cannot see it); it calls
   `DeviceGuard.allowWrite` first.
6. A new feature is one new folder (with `README.md` and `index.ts`) and one line in
   `src/index.ts`. A new RPC group is one new file in `packages/protocol/src`. A new CLI
   command is one new file in `apps/cli/src/commands`.
