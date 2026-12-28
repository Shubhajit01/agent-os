# Run the app of a project

The user presses **Run** in the top right of a project's page, and the project's own app starts on
their computer, such as `bun run dev`. Asked by the user on 2026-12-28.

Rules from the user: no LLM (deterministic code only), no cost or speed regression, no existing
feature breaks, and the command differs from project to project, so the user can change it.

## Flow

```mermaid
flowchart TD
  open[User opens a project page] --> cmd["project.appRunCommand"]
  cmd -->|NoAppRunCommandFound| hidden[No Run button]
  cmd -->|WaitingForUserToConfirm found| confirm[Run opens a dialog: the command, editable, and Run]
  cmd -->|Confirmed command| run[Run starts at once]
  confirm --> start["project.startAppRun {project, command}"]
  run --> start
  start --> saved[(app_run_commands: confirmed command)]
  start --> process[Shell runs the command in the user's folder]
  process --> event["AppRunChanged event on daemon.watch"]
  event --> header[Header: Open address, Output, Stop]
  header -->|Stop| stop["project.stopAppRun"]
  header -->|Output| output["project.appRunOutput (stream, only while the dialog is open)"]
  merged[Merged code lands in the user's folder] --> cmd
```

## Find the command (deterministic, no agent)

`findAppRunCommandInFolder`, next to `findCommandsInFolder`. Read on each `project.appRunCommand` call
until the user confirms, so a project that started empty shows Run once a requirement adds a dev
script (merged code comes into the user's folder on its own). Reading a few small files is cheaper
than keeping a copy up to date; it is the same choice as for the install and check commands. The
first match wins:

| Files in the user's folder                                | Command                                                        |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| `package.json` with a `dev`, `start` or `serve` script    | `<bun/pnpm/yarn/npm> run <script>`, manager from the lock file |
| `docker-compose.yml`, `compose.yaml` (and `.yaml`/`.yml`) | `docker compose up`                                            |
| `manage.py`                                               | `python manage.py runserver`                                   |
| `Cargo.toml`                                              | `cargo run`                                                    |
| `go.mod` and `main.go`                                    | `go run .`                                                     |
| `Makefile` with a `dev:` or `run:` target                 | `make dev` / `make run`                                        |

Anything else: no Run button until the user types a command. A confirmed command wins over what the
files say. Later: a "Run" line in the Settings tab's Commands section to change or clear it.

## Daemon

- `AppRuns` service (`packages/daemon/src/project/AppRuns.ts`), live Layer `AppRunsLive`.
- Storage: new table `app_run_commands (project PRIMARY KEY, command)`, its own table, not a key in
  `project_commands`: confirming Run must not confirm the install and checks of the tasks (D13).
- Process: `ChildProcess.make(command, { shell: true, cwd: user's folder, stdin: "ignore",
  extendEnv: true, forceKillAfter: 3 s })`, as `runProjectCommand` does, but no `CI=true` (a dev
  server watches files) and no time limit. One run per project; in-memory map of runs. The Layer's
  scope closes all runs when the daemon stops.
- Output: the last `MAX_OUTPUT_BYTES` in memory, and a `PubSub` for watchers. The first local address
  (`http://localhost:…`, `127.0.0.1`, `0.0.0.0` shown as `localhost`, `[::1]`) found in the output
  goes into `Running.address`, with terminal colors removed first.
- Events: `AppRunChanged {project, status}` in `DaemonEvent`.

RPCs in `ProjectRpcs.ts`:

| RPC                     | Payload              | Answer                                   |
| ----------------------- | -------------------- | ---------------------------------------- |
| `project.appRunCommand` | `project`            | `AppRunCommandState`                     |
| `project.startAppRun`   | `project`, `command` | nothing (`AppRunsAlready` as `ApiError`) |
| `project.stopAppRun`    | `project`            | nothing                                  |
| `project.appRunStatus`  | `project`            | `AppRunStatus`                           |
| `project.appRunOutput`  | `project`            | stream of `AppRunOutput`                 |

## GUI

- `PageTop` gets an `actions` slot at the right of the title row. `ProjectPageFrame` puts
  `AppRunControls` there, so it shows on every tab of the project.
- `NotRunning`: an outline **Run** button (play icon). Outline, not primary: each page keeps its own
  one main action. `WaitingForUserToConfirm`: the button opens a dialog with the command in an input
  and a **Run** button; the dialog says that it runs the project's code on this computer.
- `Running`: **Open** (link to the address, new tab, when there is one), an output icon button
  (dialog with the live output, terminal colors removed, sticks to the end), and **Stop**.
- `NotRunning` with `lastEnd` `EndedWithCode`/`DidNotStart`: a small notice in the Run dialog or a
  tooltip on Run, so the user can open the output of the failed run. Keep it quiet.
- Data: `project.appRunCommand` and `project.appRunStatus` load with the project page (preload, as
  gui-preload); reload the status on `AppRunChanged`, and the command on `ProjectChangeApplied` of a
  task that is done (merged code). The output stream opens only with its dialog.

## Cost and speed

No agent, no model call. One small file read and one status read per project page, no polling.
The output stream exists only while its dialog is open.

## Pull requests

1. Plan, domain schemas (`packages/domain/src/AppRun.ts`) and the `AppRuns` interface (this PR).
2. Daemon: migration, `findAppRunCommandInFolder` with tests, `AppRunsLive`, RPCs, handlers, event.
3. GUI: `PageTop` actions, Run controls, confirm and output dialogs; docs/handbook.md,
   docs/projects.md, docs/gui.md, the "How Agent OS works" dialog if it names the flow.
   When built, move this plan into docs/projects.md and delete it.
