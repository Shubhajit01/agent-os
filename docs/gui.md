# Local GUI server

The daemon serves the local GUI next to the Unix socket. The app is in `apps/gui` (Solid 2, Vite,
`@ui-sdk/solid`).
The plan for the rest is in [plans/local-gui.md](plans/local-gui.md).

## Where it listens

`DaemonServerWebSocket` listens on `127.0.0.1` only, on a free port that the OS picks at start.
`GuiOrigin` holds the address (such as `http://127.0.0.1:53121`). Nothing about it is written to
disk.

| Path            | What it does                                                  |
| --------------- | ------------------------------------------------------------- |
| `POST /session` | Swaps a one-time sign-in code for a session token             |
| `GET /rpc`      | WebSocket: Effect RPC with JSON frames, `DaemonGuiServedRpcs` |
| any other `GET` | A file of the built GUI (see below)                           |

Every request must have our `Host`, so a page that points its own name at `127.0.0.1` (DNS
rebinding) gets nothing. `/session` and `/rpc` must also have our `Origin`, so another web page
cannot call them.

## The GUI files

The `agent-os` binary has the GUI files inside it (D9). `bun run --cwd apps/cli build`
(`scripts/buildBinary.ts`) builds the GUI, writes `apps/cli/build/mainWithGuiFiles.ts`, an entry
that imports each file of `apps/gui/dist` with `type: "file"`, and compiles that entry. The entry
gives the daemon `EmbeddedGuiFiles`: each file's path in the GUI folder and its path in the binary
(`/$bunfs/root/...`). `bun apps/cli/src/main.ts` has no GUI files inside.

`AGENT_OS_GUI_FILES` wins over the files in the binary, so a developer can try a new GUI build. It
names the folder of the built GUI (`bun run --cwd apps/gui build` makes
`apps/gui/dist`). A path that is a file there gets that file. A path that is not a file, such as
`/projects/<project>/tasks`, gets `index.html`, so the app opens on that page. A missing file name (with a dot, such
as `/assets/missing.js`), a segment that starts with a dot (a dot file, or `..`), or a path that
leaves the folder gets 404. Every answer has a strict `Content-Security-Policy`:
only our own scripts, styles, images and WebSocket. The same rules hold for the files in the binary.
With neither, the daemon answers 404 with a line that says how to build the files.

The daemon lets the browser keep the files under `assets/`, which have a hash of their content in the
name, and lets it ask again for `index.html`. `index.html` draws the sidebar's frame itself, so it
shows before the script runs and until the daemon answers.

## How a tab signs in

`agent-os open` (or `agent-os` alone) starts the daemon: the full one when the home folder is
ready, else the setup daemon (`GuiLauncher`, `DaemonProcess.startSetupDaemon`). It asks that
daemon for the link, then `BrowserOpener` writes `open-gui.html` (mode 0600) in the private setup
daemon folder and opens it as an app window (`--app=file://…/open-gui.html`) in the first
Chromium browser of `appWindowBrowsersOfThisSystem` (Chrome, Edge, Brave, Chromium), started
detached. With none, or if it does not start, `open` or `xdg-open` opens the page in the default
browser. The page sends the window on to the link, so the code is never on a command line. With no browser, the command prints the link.

1. `gui.createSignInLink` (Unix socket only) makes a code and answers `<origin>/#code=<code>`.
   A code works once, for `SIGN_IN_CODE_LIFETIME` (60 seconds).
2. The page sends `POST /session` with `{ "code": "<code>" }` and gets `{ "token": "<token>" }`.
   A used, old or unknown code gets 401.
3. The page opens `/rpc?token=<token>`. A missing or unknown token gets 401 before the upgrade.
4. The page keeps the token in `sessionStorage` (this tab only) and removes the code from the
   address. A reload uses the token again; a token the daemon does not know shows "Connect to Agent
   OS", which says to run `agent-os open`.
5. When the daemon closes the socket (it stopped), an open tab shows "The daemon stopped
   answering".

`GuiSignInMemory` keeps codes and tokens in daemon memory only, so a new daemon process
(`agent-os daemon restart`, the GUI's restart, or a stop and a start) ends every session. After
the GUI's restart, the tab that asked signs in again on its own with a handover code (`GuiHandover`,
see Settings). Codes and tokens are 32 random bytes, `Redacted` in every type, and tokens are compared in
constant time.

## Live updates

`daemon.watch` streams every `DaemonEvent` from the moment the tab calls it. There is no replay,
so the tab calls it first and keeps the events, then loads the state with the list RPCs, then
applies the kept events. No change falls between the two.

- `ProjectChangeApplied`: one change of one project, with its `history` entry. The store sends it
  after the commit. The tab gets its attention level from `attentionLevelOfChange`.
- `SchedulerStatusChanged`: the scheduler of a project paused or resumed, or an attempt started or
  ended.
- `PermissionRequestsChanged`: a tool call that goes through `Permissions.answererForAttempt`
  started to wait for the user, or a waiting one ended ([permissions.md](permissions.md)). It
  blocks work.
- `PermissionSettingsChanged`: a rule was saved or revoked, or the autonomy level changed.
- `SpendingChanged`: an agent of the project used more tokens or money. It comes
  often while an agent works, so no screen loads again for it: only the amounts do, apart from the
  pages ([spending.md](spending.md)).
- `ProjectListChanged`: a project was added (`project.init`), forgotten, or got a new icon or
  color. The sidebar's project list loads again on every state change.
- `PlanningProgressChanged`: the agent started to plan a requirement, or its plan ended
  ([planning.md](planning.md#how-a-plan-goes)).

A **state change** is any event but `SpendingChanged`. Changes that come close together count once
(`createDaemonChangeCount`).

`DaemonEventsPubSub` keeps the last 1024 events for each slow watcher, then drops the oldest, so
the daemon never waits for a tab. `project.history` gives the Activity screen one page of a
project's history, newest first. Each page ends with `nextPageBefore` (the position of its last
row), which the tab passes as `before` for the next page; rows written at the same time are never
lost.

## Layout

The sidebar stays in place; only the page on its right scrolls (`AppLayout`), under its title and tabs, which also stay in place. A new page starts at
its top (`createPageScrollingToTopOnNewPage`).

The sidebar starts with the logo and the name "Agent OS", with the "How Agent OS works" button at the right
end of that row. The top of a project's page, Usage and Settings
(`PageTop`) is as high as that row, so the page title lines up with the logo. It goes from edge to edge, with a
thin line under it. The content of a project's page and of Usage starts at the same left edge as
the title; the content of Settings is in the middle of the page.

The sidebar has the projects, then what is about all projects and this computer: Usage,
Settings and the device row. "How Agent OS works" is not a page: its button opens a dialog that explains the way from a
requirement to merged code in five steps, each with a small drawing (`features/guide/`). There is no Home of all projects: each project has its own. A project row opens
the project's Home, and stays marked on every tab of it. The project's page has its icon and name,
then the tabs Home, Requirements, Tasks, Activity, Permissions and Settings, each with its own address
(`/projects/<project>/<tab>`; `/projects/<project>` shows Home too). Every tab shows only that project.

The app opens at `/` (`StartPage`): it goes on to the first project's Home. With no project yet, it
shows only "No project yet" (or what to finish first) and the button for the next step, in the middle
of the page. A project that was just added opens at its Home.

## Numbers

Each requirement and task has a number (`REQ-3`, `TASK-12`, [state.md](state.md#numbers)). In its own
tab, the number is plain text beside the name. In any other place, the number is a link to the
requirement panel or to the task on its graph, and its name shows on hover: `TextWithNumberLinks`
(`components/work-number-link.tsx`) makes a link of each number in a sentence that the project knows
(`workNumberLinksOf`). A row, card or notice that is a link itself shows the number as plain text.

## Notices

On every page, a notice at the top center says what the daemon did (`features/notices`, from
`daemon.watch`): tasks are planned ("See the tasks"), planning failed, an error paused a project, or a
task failed ("See why"). The link opens the page with the reason. A page that shows the news already
gets no notice. Good news goes away after 15 seconds; a problem stays until the user closes it or
opens that page, or until the project works again.

## Home

A project's Home is the chat with the project (`features/chat`). With no message yet, the middle
shows the logo in soft gray and "Good afternoon. What do you want to do?". Else it shows the chat,
with "Show earlier messages" at the top when there are more. At the bottom, always in view, right
above the box and as wide as it, one box with up to two rows for what waits for the user
(`NeedsYouRows`, `components/needs-you-rows.tsx`, on `LinkStack`), and one more row "3 more" when
there are more. A press on a row opens the place where the user acts:

- a tool call that an agent waits on (`createToolCallsThatNeedYou`, from `permission.overview`):
  "The agent waits for your answer", with the whole call, and "Allow once" and "Deny" (`AllowOnce`,
  `DenyOnce`). The row opens the Permissions tab for the other answers. These come first;
- a requirement that waits for the user (`createRequirementsThatNeedYou`: a question, `failed`,
  `blocked`, a plan to approve, or locked with no plan or a plan that failed), with its note ("Waits
  for your answer"): opens the requirement panel over Home.

"N more" opens the Requirements tab, or the Permissions tab when no requirement waits.
The rows load from `requirement.list`, `discussion.list`, `task.list`,
`requirement.planningProgress` and `scheduler.status`, again after each state change. Under the rows,
the box of the chat (`ProjectChatComposerBox`): the text, then the default agent with the model and
effort selects, then Send. While the agent writes,
Send is a stop button ("Stop the reply"). "The agent is writing" shows until the first text of the
reply.

The chat loads from `projectChat.messages` and follows the reply with `projectChat.watchReply`
(`createProjectChatStore`). Text that an agent wrote shows its markdown (`components/markdown.tsx`),
here and in the requirement panel and the task panel; the user's own messages show as typed. What the project puts in the chat besides the talk (news, a card, a
pause) is drawn by `app/components/project-entry.tsx`. A card has the button of its change and "Not
now". A draft that a reply started shows as a row in the chat. When the reply
made one draft and the box is empty, its panel opens. A reply that did not finish shows why, with
"Try again", and the command to sign in when the agent has no login.

An announcement is a message that code writes (`ProjectAnnouncements` in the daemon); the GUI has
the words (`app/components/project-announcement.tsx`). Only the newest one about a thing has a button,
and only while it helps: "Run", "Try again" for a task that can be retried, "Resume" while that same
pause is on.

## Requirements

A project's Requirements tab uses the same data as Home. It shows every requirement in one list, first
what waits for you, then on track, draft, planning and done. "Group by status" shows the groups, also
when one is empty. The choice stays while the app is open. The groups are: waiting for you, on track (`planned`), draft, planning (locked, and the agent plans it), done (folded). Replaced, cancelled and
discarded ones are not shown. Each row has the note and the task count,
opens the requirement panel over the tab. The three dots at its end open "Rename" and, for a draft, "Discard draft". "New requirement" opens a dialog with
the box for a new requirement (`NewRequirementComposerBox`): the branch that the work merges into,
the text, the default agent with the model and effort selects. Send calls `requirement.add` with the
text and the chosen model and effort (`modelChoice`, `effortLimit`, in the same write), and opens
the new draft's panel.

This box and the box of the chat keep the chosen model and effort for each project in the browser
(`createRememberedModelSettings`), so the daemon does not know them. As with the moved task cards,
they are lost when the daemon starts on a new port.

## Tasks

A project's Tasks tab loads `project.list`, then for each project `task.list`, `requirement.list`,
`discussion.list` and `scheduler.status`. It loads again after each state change; a
scheduler that pauses or resumes sends one too (`SchedulerStatusChanged`). It shows only that
project:

- when Agent OS could not get merged code into the project's folder (`project.getMergedCode`): how many
  changes, the folder, why, and the git command to run if one helps ([projects.md](projects.md),
  "Merged code in your folder"). It tries when the page opens, when a task is done and when the
  window gets the focus again; the rest of the page never waits for it;
- when there is a task: how many agents work now (`inFlight`);
- a notice when the project is paused (`pausedProjects`): the reason in plain words with the number of the task that met
  the error, which task an agent still finishes, a link to repair a known problem ("Connect a forge",
  "See how to sign in", "Add an agent") and "Resume" (`scheduler.resume`);
- a notice when the agent reached its usage limit and the project is not paused (`usageLimitWait`): when tasks
  start again, and "Try now" (`scheduler.resume`);
- when there is a task and the project is not paused: "Pause project" (`scheduler.pause`);
- every task in one list, each with its number, its status and a link to its requirement (`REQ-3`): first what waits for you, then
  running, in review, planned and done. "Group by status" shows the groups: waiting for you
  (`failed`, or an open question blocks it), running (`claimed`, `running`, `verified`), in review,
  planned, done (folded). The choice stays while the app is open. Discarded tasks are not shown;
- "Board" shows the same groups as columns, also when one is empty; "List" goes back. A card has the
  number, the title, the line under it, the tokens used, the link to the requirement and, when the task
  failed, "Try again". It names a status only when the column does not say it ("Failed", "Starts again").
  A card cannot be dragged: the status of a task comes from the work, so the card moves on its own. The
  board fills the window; each column scrolls on its own, and the board scrolls sideways in a narrow
  window. This choice also stays while the app is open.

The line under a task says what it waits for ("Starts after TASK-12"), or why its last attempt stopped (`Task.note`, in plain
words). Such a task has the status "Starts again", or "Stopped" while its project is paused. Only a
task with a merged PR says "Merged"; one that needed no change says "Done". A row or a card opens the task on
its graph.

## Task graph

`/projects/<project>/tasks/<requirement>/<task>`, under the project's tabs, shows the requirement's current tasks (no discarded ones)
as cards, laid out by `elkjs` (layered, top to bottom, loaded when the app is idle or with the first graph): every task
that needs nothing is in the top row, and each task is below the tasks it needs, with a line from
each. Lines leave from the middle of a card and arrive at the middle of a card; a card sits in the middle of the cards
it is joined to. A task needed from another requirement draws no line. The header has the link to the requirement, the
count of done tasks and "Pause project". A paused project shows the same notice as on the Tasks tab. The chosen task's
panel has a card each for why it waits or runs (with its PR link), what the agent does (`task.logs` with `attempt`)
and the acceptance criteria. A press on a card's title folds it, and it stays folded for the next task.
For a failed task the first card also says what the user can do, with "Try again" (`task.retry`) as its main
action and a link to the requirement to change. A failed task on the Tasks tab has the same button in its row.
A task that waits for a failed one names it.
The arrows at the top of the panel open the previous and the next task, breadth first: row by row on the
graph, from left to right (`tasksBreadthFirst`). The graph moves to the chosen card.

The user moves the graph and its cards:

- A drag on the background, the wheel or two fingers on a trackpad move the graph. A pinch, or the wheel with Ctrl or
  Command, zooms from 20% to 200% at the pointer. The buttons in the corner zoom out and in, show the actual size and
  fit the whole graph. On the keyboard: the arrows move the graph, `+` and `-` zoom, `0` fits.
- A drag on a card moves that card (Shift and the arrows on a focused card). Its lines follow. "Reset layout" shows
  when a card was moved, and puts every card back.
- A line is violet when the needed task is done, green while it runs or is in review, and gray and dashed before
  that. A card of a running task has a green border; one that waits for the user has an amber border.
- The pointer or the keyboard on a card shows its lines in black and fades the cards that are not joined to it.
- The browser keeps the moved cards (`localStorage`), so they are not daemon state. The daemon takes a free port when
  it starts, and the browser keeps them for one address, so they are lost when the daemon starts on a new port (a
  restart from Settings keeps the port).

"What the agent does now" is live, with the newest step first (`agentActivitiesOf`): the agent's words,
its thoughts and its tool calls. The small pieces of one message are one step, and a tool call is one
step while its status changes. The JSON result shows only its summary. The page keeps the newest 300
steps. While the attempt runs and has no line yet, the panel says that the agent starts, and asks
again each second. In the Tasks tab, the line under a running task is the newest step.

## Activity

A project's Activity tab loads `project.list`, then for each project one `project.history` page (the
newest 50 entries; "Show older" asks for 50 more, up to 500) with `requirement.list`, `task.list`
and `discussion.list` for the names. It loads again after each state change. The rows of the
project are newest first and stop where its loaded history stops, so no gap shows
(`mergeRowsWithNoGap`). Each row is one sentence for its change
(`sentenceOfHistoryEntry`), its time, an attention dot and label (`attentionLevelOfChange`), and
opens the requirement panel or the task on its graph. Chat messages and plan edges are left out.
Rows are grouped into days.

## Usage

The Usage page has two views. "Tokens" shows what the agents used in the chosen period
(`spending.overview`, in the browser's time zone): the tokens, a bar for each day or month (tasks,
planning, requirement chats, project chat), and the projects, agents and requirements that used the most. "Limits" shows
what is left of each agent's plan and when it resets (`agent.planLimits`). Money shows only for agents
without plan limits. The tokens also show beside each requirement and task on the other screens. What the
numbers mean, and how they stay live: [spending.md](spending.md#where-the-gui-shows-it).

## Logs

The terminal button beside the device name (`DeviceStatusRow`) opens a dialog with the daemon's log
([daemon-log.md](daemon-log.md)). `daemon.logs` runs only while the dialog is open: it sends every kept
entry, then new ones (`createDaemonLogOnScreen`). Each line has its time on this computer, "Warning" or
"Error", and the text; the details of an error are below it, in gray.

A long log stays fast. `LineList` (`ui/`) puts only the lines in view in the page; every line has the
same height, so long text is cut into lines that fit the width. A new entry adds its own lines and
leaves the others. The list stays at the newest line until the user scrolls up; "Go to the newest"
goes back. In a test with 100,000 entries (13 MB), the dialog opened in 0.2 s, all entries were there
after 1.5 s, and a scroll kept 60 frames in a second.

## Settings

The Settings page loads `daemon.status`, `agent.list`, `forge.status` (none when no forge is
connected), `settings.get` and `project.list`. It loads again after each state change and
after each of its own changes, since most of them send no event. It shows this computer (device
name, daemon version and start, home folder), how long the logs are kept (`settings.set log.keptForMinutes`), the agents by their known names (`agentDisplayName`) with Remove, and "Add Claude Code" or "Add Codex"
for the presets not added (`agent.add`, `agent.remove`; a missing adapter opens "Install the Claude
adapter?", `AdapterInstallDialog`, whose "Install adapter" sends `agent.add` with `installAdapter`). Under each agent, "Model" (Auto, "Same as in <agent>", or one of its models) and "Highest reasoning effort" (No limit, or one of its efforts; Medium at first) save with `agent.changeModelSettings`. Their lists come from `agent.modelOffer`, which starts the agent, so the app asks for them when it opens ([Preload](#preload-and-kept-answers)). They load apart from the page (`createAgentModelOffer`), and the row is keyed by name so a reload of the page does not ask again. When the agent cannot answer (for example, it is not signed in), the row says why and keeps Auto, the agent's own choice and the saved values. Then the forge with Open and Disconnect
(`forge.disconnect`), "Agents at once" (`settings.set execution.parallel`), who merges
(`settings.set review.merge`), the "Desktop alerts" switch (`settings.set alerts.desktop` `on` or
`off`; off while not chosen). Remove and Disconnect ask once more before they run. Settings has
no project rows: each project's own settings are on its Settings tab (below). The last section,
"Restart and stop", has "Restart Agent OS" and "Stop Agent OS", each with a button that asks once
more ("Restart now", "Stop now"). Stop calls `daemon.shutdown`: the daemon stops after its reply,
the socket closes, and the tab shows "Agent OS stopped". Restart is a full reload in the same tab:

1. The tab shows "Restarting Agent OS" and calls `daemon.restartInNewProcess`. The reply holds a
   new sign-in code that this process never accepts (`createSignInCodeForTheNextProcess`).
2. The daemon ends its run as a stop does (running attempts give their tasks back) and lets go of
   its lock, socket and GUI port. Then `runDaemon` starts a new daemon process from the program at
   its own path (`DaemonProcess.startWithGuiHandover`), so an update installed since the start
   loads, and exits. The new process gets the GUI port and the code in its environment
   (`AGENT_OS_GUI_PORT`, `AGENT_OS_GUI_SIGN_IN_CODE`), never in its command line.
3. The new process listens on the same port and accepts the code once, for 60 s. The tab tries
   `POST /session` with the code until it works (`FULL_DAEMON_RETRY`), saves the new token and
   loads the page again, at the same address, with the GUI files of the program that now runs.

Other tabs show "Agent OS stopped". Not built yet: a spend limit.

## Requirement panel

`/projects/<project>/home/<requirement>` opens the panel over the project's Home (from Home's rows and chat), and
`/projects/<project>/requirements/<requirement>` over the project's Requirements tab (from the tab,
notices, Activity and Usage). Close goes back to the page under it. It loads `requirement.get`,
`requirement.messages`, `requirement.list`, `requirement.planningProgress`, `scheduler.status`,
`project.list` and `agent.list`, and loads again after each state
change. On the left is the chat: the saved messages, then the turn in progress from
`requirement.chatTurn` (the user's text and the reply so far), until the saved chat holds it. Only
a draft with a default agent has a reply box. When the agent has no login (`AgentAuthRequired`), the
chat shows `AgentSignInNotice`: the command of the agent's preset to run in a terminal and a link to
install that program (`AgentSignInSteps`). Agent OS never signs in ([setup.md](setup.md), "The sign-in
of an agent"). After a failed turn the user's text is back in the reply box. Right above the reply box (or the box that changes a locked requirement), as wide, are the agent's
open questions ("Questions for you"), each with a short answer box (`ShortReply`, `discussion.answer`). On the right is the structured form, the "Ready to
lock" checks (goal, acceptance criteria, out of scope, open points) and "Lock and plan":
`requirement.lock`, then `requirement.plan`. Only a draft with a structured form can lock; the
checks only inform.

After the lock, the bottom of the form always says what happens now. The daemon knows it
(`requirement.planningProgress`), so it is the same after the panel closes and opens again:

| State                              | The panel shows                                                                         | The user can     |
| ---------------------------------- | --------------------------------------------------------------------------------------- | ---------------- |
| The agent plans                    | "Claude Code plans the tasks", the start time, and that the panel can close             | wait             |
| Another requirement is planned now | "Waits for another plan" and the name of that requirement                               | wait             |
| Planning failed                    | "Planning failed" and the reason; the sign-in command or a link to Settings if it helps | "Plan again"     |
| No plan ran, or it stopped         | "This requirement has no tasks yet"                                                     | "Plan the tasks" |
| The tasks are planned              | "2 tasks planned" and what happens with them now (also when work is paused)             | "See the tasks"  |

A requirement that can still be replaced (`ReplaceableRequirementStatus`: locked, waiting for
approval, planned, failed, blocked) never changes, so the reply box becomes "What should change":
`requirement.change` adds a new draft, and its panel opens. A draft with no messages sends its text
as the first chat message when its panel opens. The draft replaces the old requirement when the user locks it. At the bottom
of the form, "Cancel requirement" asks "Cancel this requirement?" ("Keep it" or "Cancel
requirement"), then calls `requirement.cancel`. A draft has "Discard draft" there: a dialog asks
"Discard this draft?" ("Keep it" or "Discard draft"), then `requirement.discardDraft` runs and the
panel closes.

The pencil beside the title opens "Rename requirement" (`requirement.rename`). The name shows
everywhere in the place of the first text; the chat and the form stay.

The reply box of a draft has the agent's icon at the start of its actions, and beside it two
outlined selects: the model of this requirement (`requirement.changeModelChoice`) and its highest
reasoning effort (`requirement.changeEffortLimit`). The header has no agent, model or effort. The box
that changes a locked requirement has its own selects, for the new draft: they start with the old
requirement's choices and go with `requirement.change` (`modelChoice`, `effortLimit`). Each select
names the value that counts: the requirement's own, else the agent's setting from Settings. The models:
"Auto", "Same as in <agent>", and each model that the agent offers. The efforts: each effort that the
agent offers by its name ("Medium", "High"), and "No limit". The models and efforts come from `agent.modelOffer`
(`lib/agent-model-offer.ts`, shared with Settings), which loads apart from the panel.

## Project settings

A project's Settings tab (`/projects/<project>/settings`, `ProjectSettingsOverview` in the settings
feature, centered like Settings) has two sections. "Project": the folder (with "Folder missing" when
it is gone), "Change icon and color", which opens the same picker as Add a project ("Save icon and
color": `project.setAppearance`), and the row "Forget project", whose Forget button
(`project.forget`) asks once more ("Forget it?"). After Forget, the project's page says that the project is not in Agent OS.

The second section, "Commands" (`ProjectCommandsSection`), shows the install command and the checks
of the project (`project.commands`). Until the user confirms, they are what the daemon found in the
project's files, and the row says "Not confirmed yet. No command runs before you confirm." The user
can change the lines, add or remove checks, and press "Confirm commands" (`project.confirmCommands`);
later changes use "Save commands", shown only while the lines differ from the confirmed ones. Empty
lines are left out; empty commands are allowed (the daemon then runs nothing). Confirming sends no
event, so the section loads again after the save. The last row, "Run", holds the command of the Run
button, with "Save command" and "Clear command".

## Run button

At the right of a project's name, on every tab (`features/app-run`, passed to `PageTop` as `actions`):

- Nothing, until a command is known (`project.appRunCommand`, `project.appRunStatus`).
- **Run** (outline: a page keeps its own main action). A command that is not confirmed opens "Run the
  app" with the command in an input (`project.startAppRun`).
- While it runs: **Open** (when the app printed a local address), the output button and **Stop**.
- After a run that failed, the output button stays, with a red dot.

The output dialog streams `project.appRunOutput` only while it is open. The command loads again on
`AppRunChanged`, `MergedCodeInFolder` and when the user comes back to the window. These two events
reload nothing else (`isOnlyForTheRunButton`).

## Add a project

The + next to "Projects" in the sidebar opens the dialog (it shows only when there is a project);
with no project yet, the sidebar shows "Your projects show here" (`EmptyState` size `compact`) with an
`outline` "Add a project" button in the place of the heading and the list. The dialog opens only when
this computer is ready (see "Setup page"). Step 1 ("Choose a project folder")
starts at `~`. A frame holds the path (the up button, then the last three folders as buttons) and
the folders by name, git repositories with their own icon and "Repository". The list loads 100
folders at a time (`FOLDER_PAGE_SIZE`) and asks for the next page when the user scrolls near its
end. The check of the open folder
(`project.folderUse`) loads on its own, so it never holds the list. A press on a folder
opens it; the path takes the user back. A folder that is already a project (its path is in
`project.list`) stays in the list with the project's icon and "Added as <name>", and cannot be opened. "Use this folder" takes the open folder. The daemon says
what can be done with it (`project.folderUse`, the same rules as `project.init`): a folder inside a
repository shows "Open <repository>" in its place; a folder that is already a project, that has
repositories in it, or that has too many files has the button off, and the dialog says why.
When the open folder is a plain folder, the dialog says that Agent OS makes it a repository when it is added, and commits its files except secret files. "Use this folder" goes to step 2 ("Name, icon and
color"): the name (the folder's name at first; also the forge repo name), the color and the icon
(`ProjectLookPicker`, shared with Settings). "Add project" calls `project.init` with the path, the
name, the look (saved in the same first record) and `makeRepositoryAndFirstCommitIfMissing`,
and closes the dialog.
`ForgeRepoNameTaken` puts the daemon's free name in the field and says so; any other error shows
the daemon's message (no forge connected, not a git repo, no commit).

- `device.listFolders(path, after)` is the repo picker. `FolderBrowser` lists one page of the
  folders in `path` (an absolute path, `~`, or a path from the user's home folder) by name, after
  the name `after`, with `isGitRepo` when a folder has a `.git` entry, and `nextPageAfter` when
  more follow. No files and no hidden folders. It looks at entries only up to the end of the
  page, and it never opens a file.
- `project.setAppearance` saves the icon and color the user picked (`ProjectAppearance`) in the
  project record. `project.list` gives them back; a project with none shows the default icon.

## Requirement chat

`requirement.chatTurn` is one chat turn as a stream. Each `AgentWritingReply` holds the whole reply
so far (not only the new part), so a tab can draw the last one and drop the rest. The agent answers
in JSON; the daemon sends only its `reply` field as it grows. The stream ends with
`ChatTurnFinished`, after the reply and the structured form are saved. That item is the true reply.
The CLI uses the same RPC and reads only the last item.

## Setup from the GUI

With no home folder, `agent-os daemon run --setup` starts a setup daemon. Its socket and pid lock are
in `<TMPDIR>/agent-os-setup-<uid>` (mode 0700, checked at each start). On the socket it serves
`SetupDaemonServedRpcs`; to the GUI only `setup.status`, `setup.accept` and `daemon.doctor`.
`setup.accept` makes the home folder with consent `via: "gui"` (`GuiSetup`), replies, then the setup
daemon stops and the same process starts the full daemon on the same GUI port. Sessions stay, so the
tab reconnects with its token and gets the full API. `HomeNotOurs`: the folder is there but has no
marker; `setup.accept` adopts it only when its payload says `adoptExisting: true`.

The tab asks `setup.status` before anything else; the full daemon serves it too and always answers
`Ready` (`SetupFinishedHandlersLive`). `WaitingForConsent` shows "Welcome to Agent OS" with the
folder and what goes in it; `HomeNotOurs` shows "Use this folder for Agent OS?" with the first 20
names in the folder (`firstEntries`, `entryCount`). "Create the folder" or "Use this folder" calls
`setup.accept` (`adoptExisting` is true only on the second page), shows "Setting up", and tries the full daemon about 80 times, 250 ms apart
(each try waits at most 4 s), each time on a new socket: `setup.status` must say `Ready` and `daemon.status` must answer (for a moment
the setup daemon still answers and says `Ready`, but has no `daemon.status`). Then the setup
daemon's client closes and the tab goes to `/setup`.

## Setup page

`/setup` is like the install wizard of a desktop app: one guide card, one main button, no sidebar. What
each step means and how the daemon installs it: [setup.md](setup.md).

The card (`SetupStep`) holds Git, the forge and the coding agents. All agents are one step, because
one agent is enough. Its top says how many steps are ready (`countSetupSteps`). A step that asks something, runs or failed is a white card; the others are one line.

Setup, and each page that shows when the tab is not connected (consent, sign-in, restart, stopped), is a
`PageBesideColorPanel`: a panel with an indigo glow and a short message on the left, the page on the right.
The message fits what the page shows. On Setup it follows the state (`panelMessageOfSetup`), such as "Look for
the window from Apple" while Apple's installer waits for the user.

```mermaid
stateDiagram-v2
  direction LR
  Choosing --> Installing: Install
  Installing --> Finished: every part and one agent are ready
  Installing --> Choosing: Stop the install, or a part failed
  Finished --> [*]: Add a project
```

`AppLayout` watches `computerSetup.watch` for the whole app (`createComputerSetupWatch`), so the page and
every "Add a project" see each change at once. `phaseOfSetup` gives the page's phase:

- **Choosing.** Each line says "Ready", "Will be installed" or "Will be started". The user picks the forge
  ("Managed Gitea", or "My own Gitea" with its address and a token, which stays in memory and goes out
  `Redacted`), the agents (Claude Code is picked at first when there is none) and desktop alerts (on at
  first; only with an "Install" button, whose press saves it). The press of "Install" is the yes to all of it: it saves `alerts.desktop`, then calls
  `computerSetup.install`. With their own Gitea, the forge says "Will be connected". When only the forge
  stopped, the button is "Start the forge". A signed-out agent shows the command to run
  in a terminal; when only its login is missing, there is no button.
- **Installing.** The same lines show a spinner, what runs now, and a bar with megabytes for a download.
  A line says so when the user must act in Apple's window. A closed window stops nothing.
- **Finished.** "Add a project" is the main button.

A failed line shows the daemon's reason, and the button is "Try again". An own Gitea that refuses its token
asks for the address and a new token. An own Gitea that is down has no button: only the user can start it, and
the line says so.

On Linux and Windows, Agent OS cannot install git (it never asks for admin rights). The line
then shows the command or the official page (`helpForTool`), and "Install" is off until the tool is there. The
daemon looks again every 10 seconds, so the page needs no "Check again".

**Setup comes before the first project.** While the computer is not ready (`computerIsReady`):

- the app opens on Setup when there is no project (`createSetupAtTheStart`, once for each load, so that "Do
  the rest later" works);
- the empty pages and the sidebar show "Finish setup" in the place of "Add a project"
  (`FirstProjectStepButton`), and the + in the sidebar goes to Setup;
- with projects, the sidebar says what is wrong (`SetupProblemNotice`). When the managed
  forge stops, the daemon starts it again on its own, and the sidebar says "Starting the forge". "Open setup" shows only when the user can do something
  (`agentOsSolvesTheProblem` is false).

## Desktop alerts

The daemon shows an OS notification for each event that blocks work (D10): a question from an
agent (`discussion.opened`), a plan that waits for approval (`requirement.plan.approval.asked`),
and a new tool call that waits for an answer (`PermissionRequestsChanged`; each waiting request
shows once). Nothing else gets an alert. `DesktopAlerts` (`alerts/`) reads the setting
`alerts.desktop` at each event: `notChosen` (the default) and `off` show nothing, `on` shows. So no
alert shows before the user says yes (with "Install" on the Setup page, with the Settings switch, or with
`agent-os settings set alerts.desktop on`). The texts come from `desktopAlertOfChange` and
`desktopAlertOfPermissionRequest` (domain): the project name in the title, the question or the
tool call in the body (at most 200 characters). `DesktopNotifierSystemCommand` runs `osascript`
on macOS and `notify-send` on Linux, with each text as an argument of its own. An alert that
cannot show is logged as a warning; the daemon goes on.

## What the GUI cannot call

`DaemonGuiServedRpcs` is what the daemon serves, less `rpcsTheGuiNeverGets`: `task.gitCredential`
(the forge token is for git only) and `gui.createSignInLink`. The GUI does get `daemon.shutdown`
(the owner asked for a stop button, 2026-12-26). The handlers are
the same ones the Unix socket uses (`DaemonHandlersForEveryTransport`).

## The CLI and the GUI

Each CLI command has its place in the GUI, except the ones in the last rows, on purpose.

| CLI                                                         | GUI                                                                               |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `setup`, `doctor`                                           | Setup from the GUI, Setup page (it also installs)                                 |
| `init`, `projects list`, `projects forget`                  | Add a project; sidebar; a project's Settings tab                                  |
| `forge setup`, `forge status`, `forge disconnect`, `status` | Setup; Settings                                                                   |
| `agent add`, `agent list`, `agent remove`                   | Settings, Agents (installs a missing adapter after a yes); Setup                  |
| `req add`, `req chat`, `req log`                            | Home's chat; New requirement; requirement panel                                   |
| `req lock`, `req plan`                                      | Requirement panel: Lock and plan, Plan (and Approve plan, which only the GUI has) |
| `req change`, `req cancel`                                  | Requirement panel: What should change, Cancel requirement                         |
| (none)                                                      | Rename and Discard draft, in the lists and the requirement panel                  |
| `req list`, `req show`                                      | Home; Requirements                                                                |
| `discuss`                                                   | Requirement panel, "Questions for you"                                            |
| `tasks`, `tasks retry <task>`, `logs <task>`                | Tasks; task graph and its live log                                                |
| `scheduler status`, `pause`, `resume`                       | Project Tasks tab: agents at work, Pause project, Resume                          |
| (none: `tail -F ~/.agent-os/daemon.log`)                    | Show logs, beside the device name                                                 |
| `settings`                                                  | Settings, Permissions                                                             |
| `open`                                                      | (opens the GUI)                                                                   |
| `daemon stop`, `restart`                                    | Settings, Stop Agent OS and Restart Agent OS                                      |
| `daemon start`, `run`, `uninstall`                          | No: the GUI runs on the daemon                                                    |
| `setup` secrets on Linux with no secret manager             | Not yet: the consent to keep secrets in files is only in `agent-os setup`         |
| `git-credential`                                            | No: git calls it, with a token the GUI never gets                                 |

## Loading and empty states

Nothing in the app looks like loading: no gray shapes and no "Loading" text (Shubhajit, 2026-12-28). A
part whose content is late stays empty (`WaitingForContent`, with a label for screen readers), and
the parts that need no answer show from the start, such as the tabs of a project. When an answer takes
more than 1 s, one thin line moves at the top of the window until it is there (`late-line` in
`app.css`). Work that takes real time keeps its sign: the agent writes, a plan runs, an install, a
restart.

The lists of the Tasks and Requirements tabs are virtual (`ui/virtual-rows.tsx`): only the rows in
and near the window are on the page. So the browser's find on page does not see the others, and each
of the two tabs has a search box. A board column comes in steps (`lib/rows-in-steps.ts`): its first 40
cards with the press, then 100 more after each paint, until all are there.

The token tips of all rows and cards share one tooltip (`RowDetailsTip` and `RowDetailsTipBubble` in
`ui/details-tip.tsx`), because a tooltip for each row made a list open slowly.

Rows, board cards, task graph cards and chat messages have `content-visibility: auto`
(`ui/far-from-screen.ts`): the browser skips layout and paint for the ones far from the screen, and
find on page still finds them.

Long device and project names end in an ellipsis, with the full name as a tooltip.

### Preload and kept answers

The app asks the daemon before the user needs the answer, and shows the last answer while it asks
again (stale-while-revalidate). `lib/kept-answers.ts` keeps the newest answer to each question in
memory, for as long as the tab is connected.

```mermaid
flowchart LR
  start[App opens] -->|every tab, Usage, Settings, models of each agent| ask[Ask the daemon]
  project[Another project opens] -->|every tab| ask
  change[The user changes something] -->|every tab, Usage, Settings| ask
  link[Pointer or focus on a link] -->|data of its page| ask
  ask --> kept[(Kept answers)]
  open[Page opens] --> has{Kept answer?}
  kept --> has
  has -->|yes| old[Show it at once] --> again[Ask again, show the new answer]
  has -->|no| wait["Empty, a thin line after 1 s"] --> again
```

- `app/preloads.ts` says what is asked early. The answers for every tab of the open project, Usage and
  Settings are kept ready (`keepReady`), so these pages open with their data. They are asked one at a
  time, after the open page has its own answers. The router runs a route's
  `preload` when the pointer rests on a link to it for 20 ms or the link gets the focus
  (`intentPreload`).
- A page reads its data with `createAnswerOnScreen`. Solid's `from` shows the kept answer with no
  loading state. A reload of an open page (a state change, a saved setting) keeps the old content
  until the new answer comes. A press during a reload does not wait for it.
- Every change that the user makes goes through `useDaemonClientForChanges`. When it ends, all kept
  answers go, except the models and the plan limits of the agents, so no page shows a value from before it.
  The questions that are kept ready are asked again at once.
- A new answer that says the same as the kept one is not shown again, so the page does not draw itself
  for nothing.
- A page that opens while its preload still runs waits for it: a shared read (see below) is not asked
  twice. An answer that is not shared shows first, then the new one.
- The models and the plan limits of an agent start that agent, so one answer counts as new for a minute. A reason why an
  agent cannot answer, such as "not signed in", is not kept.
- The daemon saves the last models and plan limits of each agent (`agent.savedFacts`, no agent
  start). The app gets them when it opens, so the model lists and the plan limits show at once while
  the agent starts. Saved plan limits say "As they were 2 h ago" until the new ones arrive.
- Reads whose every change comes with a `daemon.watch` event (projects, requirements, discussions,
  tasks, permissions, history, scheduler, amounts) are shared (`lib/shared-reads.ts`): two parts of a
  page that need the same read ask once. An event makes only the reads of its project, and the reads
  about all projects, old. So a change in one project loads only that project again. A change by the
  user makes every read old, and so does an age of 30 seconds.
- After an event, the answers of the project's tabs are asked again, so that no tab opens with a
  state from before.
- The project list is never a kept answer: the start page and the project page decide from it
  where the user goes. The folders of "Add a project" are not read before the dialog opens.

### The result of a press at once

A press shows its result before the daemon saved it (`createInstantChanges` in
`lib/instant-change.ts`): the autonomy level, Revoke, an answer to an agent, Rename, "Discard draft",
"Approve plan", "Pause project", Resume, "Try now", "Try again", and a project's icon and color. The
settings of the Settings page do the same with a store of their own (`device-settings-editing.ts`).

```mermaid
flowchart LR
  press[Press] --> shown[Every screen shows the expected change]
  press --> save[The daemon saves it]
  save -->|saved| newer[Answers asked after the save have it: show them as they are]
  save -->|not saved| back[The old value is back, and a notice says why]
```

- An expected change belongs to one question (`expectedChangeOf`) and shows on top of its answer,
  the kept one and the new one, until an answer that was asked after the save arrives. So the old value
  never shows in between.
- The changes of one page part are saved in the order of the presses.
- When the save fails, a notice at the top of the page names what did not change, with the reason.
  For Rename it also has the new name. The answer to a question is back in its box, also when the user
  closed the panel before the save failed.
- What takes real time keeps its sign: the agent writes, a plan runs, an install, a restart.

A page change has no fade: the next page shows at once. A requirement's panel opens over its
project's Home or Requirements tab as a dialog.

A page with nothing to show has a small drawing, a title and at most one button (`EmptyState`), with no
border, in the middle of the rest of the page, and shows no
empty groups or tabs:

- **No project yet** (every page, `NoProjectYetState`): "Add a project", the page's only main
  action, or "Finish setup" while this computer is not ready. The sidebar card, the pages and the + button all open one dialog, which the app layout
  holds (`useAddProjectDialogOpening`).
- **No requirement yet** (Requirements).
- **No task yet** (Tasks).
- **Nothing happened yet** (Activity).
- **No agent worked in the last 30 days** (Usage; the period control stays).
- **No agent** (Home's chat box and the "New requirement" box): "Add an agent first" opens Settings.
