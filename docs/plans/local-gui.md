# Plan: the local GUI

The GUI becomes the main way to use Agent OS on one device. It covers the whole journey in
[handbook.md](../handbook.md), from the first start to merged code. The CLI stays as it is (thin,
one RPC per command). This work does not remove it.

- Screen designs (accepted by Shubhajit on 2026-12-25):
  <https://claude.ai/artifact/HPCQvwb38V6pmiUZb2yzxx>, page "Version 2".
- UX research (40 questions, the attention model, why chat sits at the center but is not the only
  view): <https://claude.ai/artifact/VcuWUPa9VynbgMh86sk46N>.

## How it fits

```mermaid
flowchart LR
  B[Browser tab: GUI, Solid 2] -- Effect RPC over WebSocket, 127.0.0.1 --> D[Daemon]
  CLI[agent-os CLI] -- Effect RPC, Unix socket --> D
  D --> DB[(agent-os.sqlite)]
  D -- ACP --> A[Coding agent]
  D -- HTTP + git --> F[Forge]
```

The daemon serves the GUI files and a WebSocket on `127.0.0.1`. Both transports use the same
handlers. The GUI uses the same `@agent-os/protocol` schemas, so it is typed end to end.

## The UX model

The user gives requirements, and the rest starts on its own. So the GUI does not ask the user to
watch work. It routes each event by how much it needs the user:

| Level         | Example                                        | Where it shows                           |
| ------------- | ---------------------------------------------- | ---------------------------------------- |
| Blocks work   | An agent asks a question; a task waits for you | "Needs you" on Home, and a desktop alert |
| Decision soon | A draft is ready to lock                       | "Needs you" on Home, no alert            |
| Good news     | A requirement merged                           | The one-line summary on Home             |
| Routine       | A task started, a check passed                 | Activity only                            |

Chat is at the center (the Home composer and the requirement chat), but lists and the task graph
stay, because the user must see the whole state at a glance.

## Screens

| Screen                 | What the user does                                                                                                 | RPCs (new in bold)                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Home                   | Reads a one-line summary, answers what "Needs you", sees requirements by status, starts a new one in the composer. | requirement.list, discussion.list, discussion.answer, **daemon.watch**    |
| Requirement panel      | Chats with the agent on the left; the structured form fills on the right. "Lock and plan".                         | requirement.add/chatTurn/messages/lock/plan                               |
| Requirements           | All requirements, grouped by what happens next, filtered by project.                                               | requirement.list, **daemon.watch**                                        |
| Tasks (list and graph) | All tasks grouped by status; the graph of one requirement with a detail panel and the live log.                    | task.list, task.logs, scheduler.pause/resume, **daemon.watch**            |
| Permissions            | Picks an autonomy level for each project, sees and revokes the rules they gave.                                    | **permission.\*** (see below)                                             |
| Activity               | What changed, when, by whom (the `history` table).                                                                 | **project.history**                                                       |
| Settings               | Agents, forge, settings, daemon status and version, forget a project.                                              | agent.\*, forge.\*, settings.\*, daemon.status, project.forget            |
| Add a project (dialog) | Picks a repo folder, then an icon and a color for the sidebar.                                                     | **device.listFolders**, project.init, **project.setAppearance**           |
| Setup (first start)    | Consents to the home folder, checks tools, starts the forge, adds an agent and a project.                          | **setup.status**, **setup.accept**, daemon.doctor, forge.setup, agent.add |

Setup, Activity and Settings are not drawn in the accepted style yet. Each one is drawn and shown to
Shubhajit before it is built.

Sidebar: Home, Requirements, Tasks, Permissions, Activity; then Projects (each with its own icon and
color, and a `/RUNNING` or `/IDLE` tag); then spend this month, Handbook and Settings; then the user
row. Agents live in Settings.

## Design rules

Shubhajit set these rules on 2026-12-25. They hold for every screen.

- Fonts: Geist and Geist Mono only. No weight above 600.
- Scale: a hybrid scale on a 4/8 point grid. Text sizes 12, 14, 16, 20, 24, 32, 40. All spacing in
  steps of 4.
- Hierarchy comes from type and space, not color. No card-style boxes in dialogs or panels.
- Never a solid icon tile (a colored square with a white icon). A project shows only its line icon
  in its own color.
- Icons: Solar. The sidebar uses the two-tone (duotone) style. A close button is the plain Solar X,
  never the circled X.
- Buttons are compact by default: 32 px high, 14 px text. A full-width main action can be 40 px.
- Inputs look like the requirement chat input: a 1 px light border and a 16 px radius. The Home
  composer stays as it is.
- Lists follow the grouped status list (an uppercase status pill, a count, rows below).
- The task graph follows the Instant.io canvas: white nodes with soft, cool shadows, a color
  thumbnail that shows the task status, thin gray lines, a dotted canvas.

## Decisions (recommended option first)

| #   | Question                         | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Other options                                                                                                               |
| --- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| D1  | What shape is the app?           | A local web app that the daemon serves (Shubhajit chose this on 2026-12-24). `agent-os open` (and `agent-os` with no command) starts the daemon if needed and opens the browser.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | A desktop shell. It can wrap the same app later.                                                                            |
| D2  | Transport                        | `DaemonServerWebSocket`: Effect RPC over WebSocket, the same handlers. Browser side: `DaemonClientWebSocket`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | HTTP and server-sent events: more code, two shapes.                                                                         |
| D3  | Local safety                     | Listen on `127.0.0.1` only. `agent-os open` asks the daemon over the Unix socket for a one-time code (`gui.createSignInLink`) (random, valid 60 s, used once) and opens the URL with the code in the fragment, so the code is not in `ps` output for long and it is no use after the first load. The page swaps the code for a session token with `POST /session` (the WebSocket needs the token before it opens), keeps the token in `sessionStorage`, and clears the fragment with `history.replaceState`, so the browser history keeps no secret. Session tokens live only in daemon memory: a daemon restart ends them. The daemon checks Host, Origin and the token on connect. With no valid code or token the page shows "Run `agent-os open` to connect" and makes no other call. | A long-lived token in the URL: it leaks through `ps` and the browser history. No token: any web page could call the daemon. |
| D4  | Which RPCs does the GUI get?     | All except `task.gitCredential` (the forge token) and `daemon.shutdown`. A new group `DaemonGuiRpcs`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | All RPCs.                                                                                                                   |
| D5  | Stack                            | Solid 2, `@solidjs/router` 2, `@ui-sdk/solid` (beta, exact pin) for popups, menus and focus. Own CSS with design tokens. Vite. Task graph: SVG with an `elkjs` layout. Why Solid 2 and the UI SDK: Shubhajit chose them on 2026-12-12 because they are made for agent development; we add their skill and docs to the repo because agents have not seen them. Why elkjs: it lays out a layered graph (a DAG with ordered edges) with no DOM, so the graph code stays plain SVG and the layout runs in a test.                                                                                                                                                                                                                                                                             | Tailwind; a component kit.                                                                                                  |
| D6  | Live updates                     | A stream RPC `daemon.watch`: one event for each applied change; the GUI gets its attention level from `attentionLevelOfChange`. The GUI reloads only what the change touches. No polling.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Poll every few seconds.                                                                                                     |
| D7  | First start (no home folder yet) | `agent-os open` starts the daemon in a setup-only mode. To the GUI it serves only `setup.status`, `setup.accept` and `daemon.doctor` (the tool check of the Setup page); on its socket also `daemon.shutdown` and `gui.createSignInLink` (`SetupDaemonServedRpcs`). It writes nothing to disk before `setup.accept`: its socket, pid lock and code live in a private temp folder (mode 0700) that the OS user owns, and a second setup daemon finds the lock there and exits. This changes a rule in docs/overview.md ("only `agent-os setup` makes the home folder after a yes"): a click on "Set up" in the GUI is the same yes, because only a page with a valid code can send it and the page shows the same text as the prompt. The PR that adds this mode updates docs/overview.md. | Keep `agent-os setup` in the terminal first.                                                                                |
| D8  | Pick a repo folder               | A read-only RPC `device.listFolders(path)` that lists folders and says which are git repos.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | A text box for the path.                                                                                                    |
| D9  | Ship                             | `bun build` puts the built GUI files in the one `agent-os` binary.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | A separate download.                                                                                                        |
| D10 | Desktop alerts                   | The daemon sends an OS notification for "blocks work" events only. Setup asks before it turns them on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Web Push: needs an internet push service.                                                                                   |

## New things the daemon needs

- `DaemonServerWebSocket` (static files, token check) next to `DaemonServerUnixSocket`.
- `DaemonGuiRpcs`: `DaemonRpcs` less the two RPCs of D4. The new RPCs join `DaemonRpcs` in feature
  groups.
- `daemon.watch`: a stream fed by `ProjectStateStore.applyChange` (a PubSub in the daemon).
- `requirement.chatTurn`: one chat turn that streams the agent's text as it comes, then the answer. The stored chat
  stays the same (user messages and final replies only).
- `project.history`, `device.listFolders`, `setup.status`, `setup.accept`.
- `project.setAppearance`: the icon and the color of a project (two columns on `projects`).
- Spend: token use and cost from ACP `usage_update`, summed for each month.
- Permissions: an autonomy level for each project (Careful, Balanced as the default, Hands-off),
  agent permission requests that wait for the user, and the rules the user gave
  (`permission.overview`, `permission.answer`, `permission.revoke`, `permission.setAutonomy`). Today
  `AgentRuntimeAcp` answers every request from the access mode, so this is a new flow. It gets its
  own interfaces PR, and the handbook changes with it.

## Setup mode (PR 5d)

PR 5d comes in two parts: the interfaces (`GuiSetup`, `SetupDaemonFolder`, `SetupStatus`,
`SetupDaemonServedRpcs`, consent `via: "gui"`), then the Layers, the run loop and docs/overview.md.

```mermaid
sequenceDiagram
  participant O as agent-os open (PR 10)
  participant D as daemon process
  participant T as GUI tab
  O->>D: daemon run --setup (no home folder)
  D->>D: SetupDaemonFolder.prepare (temp, 0700): socket and pid lock there
  O->>D: gui.createSignInLink over the setup socket
  O->>T: opens the link
  T->>D: setup.status: WaitingForConsent
  T->>D: setup.accept (the user clicked "Set up")
  D->>D: DeviceGuard.setup via gui; setup daemon stops
  D->>D: full daemon starts on the home folder
  T->>D: reconnects with its session token: full API
```

- **Run loop** (`runDaemon`): `DeviceGuard.state` is `ready`: the full daemon, as today. Not
  ready and no `--setup`: `HomeNotSetUp`, as today. Not ready and `--setup`: the setup daemon runs
  until `setup.accept` or a stop. After it, the state is read again: `ready` starts the full daemon
  in the same process; anything else ends the process.
- **Setup daemon**: `Lifecycle` and the Unix socket use `HomeAt(SetupDaemonFolder.path)`, so a
  second setup daemon finds the pid lock and stops. `GuiSetup` uses `DeviceGuard` on the real
  `Home`. It serves `SetupDaemonServedRpcs` on the socket and `SetupDaemonGuiServedRpcs` on the
  WebSocket. No state database, no forge, no agent: nothing is written in the home folder before
  the yes.
- **Same tab after the yes**: the GUI HTTP server and `GuiSignIn` are built once for the process,
  outside both modes. So the port and the tab's session token stay, and the tab only reconnects.
  If the Bun server cannot take the full daemon's routes on the same server, the setup daemon
  makes a sign-in code for the full daemon and `setup.accept` gives the page its new address.
- **A folder that is not ours**: `HomeNotOurs`. The GUI never adopts a folder; the page tells
  the user to run `agent-os setup`.
- **docs/overview.md** rule 2 changes in the Layers PR: a click on "Set up" in a signed-in GUI
  page is the same yes as the prompt. The handbook gets the flow with `agent-os open` in PR 10.

## Permissions (PR 8)

PR 8 comes in four parts: (a) the interfaces; (b) the Layers: `Permissions`, the ACP driver and
the task runner use the answerer, Careful merges; (c) Careful: the user approves the plan (its own
interfaces: a requirement status and a change); (d) the Permissions screen. Each part with a flow
change updates the handbook, and (b) moves this section into `docs/permissions.md`.

- Domain (`Permission.ts`): `AutonomyLevel` (`Careful`, `Balanced` as the default, `HandsOff`),
  `RequestedToolCall`, `PermissionRule` (allow or deny, a tool kind, a subject pattern with `*`,
  scope `WholeProject` or `OneTask`), `PermissionRequest` (waits for the user),
  `PermissionAnswer`, `PermissionOverview`, and the pure rule `decideToolCall`.
- How a tool call is answered (`decideToolCall`): a `read-only` session (chat, planning) only
  reads, never asks. Else a rule the user gave decides (`deny` wins). Else reading and work in
  the worktree are allowed, `HandsOff` also allows `fetch`, and the rest waits for the user. With
  no rules this gives the same answers as the code today, except that "waits for the user"
  replaces "denied" for a task attempt.
- `Permissions` (new `permission` feature): `answererForAttempt` (scoped to the attempt), then
  `overview`, `answer`, `revoke`, `autonomyOf`, `setAutonomy`. `AgentRuntime.open` takes an
  optional `answerToolCall`; the driver sends `allow_once` or `reject_once`, never an `*_always`
  option, so the rules stay with Agent OS.
- Waiting requests live in daemon memory; an attempt that stops ends them. Rules and levels are
  rows (`permission_rules`, `project_autonomy`). `daemon.watch` sends `PermissionRequestsChanged`;
  a waiting request blocks work (Needs you, desktop alert).
- Careful: the `PullRequestSync` does not merge, the user merges in the forge (as
  `review.merge` `manual`, for that project only). One rule: Careful always means `manual`;
  Balanced and Hands-off use the device setting `review.merge`. Hands-off: `fetch` needs no question.
- RPCs (`PermissionRpcs`): `permission.overview`, `permission.answer`, `permission.revoke`,
  `permission.setAutonomy`. The level sits with the rules, so it is not in `ProjectRpcs`.

```mermaid
sequenceDiagram
  participant A as agent (task attempt)
  participant R as AgentRuntimeAcp
  participant P as Permissions
  participant T as GUI tab
  A->>R: session/request_permission (fetch npmjs.org)
  R->>P: answerToolCall
  P->>P: decideToolCall: AskTheUser
  P-->>T: PermissionRequestsChanged
  T->>P: permission.answer AllowAlways
  P->>P: save rule (WholeProject)
  P->>R: Allowed
  R->>A: allow_once
```

## Order of PRs (each through ship-pull-request)

1. Docs: this plan.
2. Interfaces: `DaemonGuiRpcs`, the new RPC schemas, the `daemon.watch` event schema. No live code.
3. `DaemonServerWebSocket`, the one-time code and session tokens, served next to the Unix socket.
   Handbook: the new way to connect. Static files move to PR 4, which has the files.
4. `apps/gui` skeleton and the static files that the daemon serves: Solid 2, Vite, the ui-sdk skill and docs in the repo, the WebSocket client,
   the app shell (sidebar), the connection state. A Playwright smoke test against a test daemon.
5. Live Layers for the new RPCs, in four PRs: (a) `daemon.watch` and `project.history`;
   (b) `project.setAppearance` (moves into `ProjectRpcs`) and `device.listFolders`;
   (c) `requirement.chatTurn`, which replaces `requirement.chat`; (d) setup mode, with the
   handbook and docs/overview.md: setup from the GUI.
6. Screens: Home and the requirement panel.
7. Screens: Requirements, Tasks list and graph, task detail, live log.
8. Interfaces, then Layers, then the screen: Permissions and autonomy levels. Handbook: the new
   permission flow.
9. Screens: Setup, Activity, Settings, Add a project (each drawn and shown first).
10. `agent-os open`, GUI files inside the binary, desktop alerts. Handbook: `agent-os open`.

Each PR that changes a flow updates docs/handbook.md in the same PR.

## Tests

- Logic (view models, the reducer of watch events) with `bun test` and fast-check.
- End to end with Playwright against a daemon with the fake agent and the fake forge.

## Open points

- Vite with `vite-plugin-solid` for Solid 2: done in PR 4 with `@solidjs/vite-plugin` 3.0.1.
- `@ui-sdk/solid` is beta (0.1.0-beta.26). Pin an exact version.
- Names picked in the interfaces PR: `daemon.watch` (it also carries scheduler events, so it is
  not only about one project), `requirement.chatTurn`, `project.setAppearance`.
  The new RPCs are in feature groups in `DaemonRpcs`; `DaemonGuiRpcs` is `DaemonRpcs` less two.
  No `task.get`: the task panel uses `task.list`.
- Spend needs ACP `usage_update`. Check in PR 5 that the agents we support send it; if not, the
  sidebar hides the spend line.
- The sidebar and Home show the scheduler, forge and daemon state. The GUI gets them from
  `scheduler.status` and `daemon.status` at connect, then from `daemon.watch` events
  (`SchedulerStatusChanged`). Forge status comes from `forge.status` at connect; a forge event
  joins `DaemonEvent` when the GUI needs it.
