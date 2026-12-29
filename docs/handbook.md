# Handbook: how Agent OS works, step by step

This page tells the full story of Agent OS in plain words. It follows the user from the first
command to merged code. For each step it says what you do, what the system does, and where the
code is. The other KB pages give the full rules. This page is the map.

## The idea in one paragraph

You tell Agent OS what you want, in a chat. Agent OS writes down a clear requirement. When you
lock it, an agent cuts it into small tasks. Agents then do the tasks, each on its own git branch.
Each finished task becomes a pull request (PR). Agent OS checks the PR and merges it. When a task
is merged, the tasks that wait for it start. You only give requirements and answer questions.

In the GUI, the "How Agent OS works" button at the top of the sidebar tells this story in five short steps with pictures.

## The parts

```mermaid
flowchart LR
  You -- types commands --> CLI[agent-os CLI]
  CLI -- one RPC per command, Unix socket --> D[Daemon]
  D -- reads and writes --> DB[(agent-os.sqlite)]
  D -- starts and talks to, ACP --> A[Coding agent]
  D -- git push, PR calls --> F[Forge: Gitea]
```

| Part             | What it is                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| **CLI**          | The `agent-os` command. It reads your command, calls one RPC on the daemon, and prints the answer.        |
| **Daemon**       | A program that runs in the background on your computer. It holds all state and does all the work.         |
| **SQLite file**  | `~/.agent-os/agent-os.sqlite`. All requirements, tasks, projects and settings. Nothing goes in your repo. |
| **Forge**        | Gitea (managed local binary, or your own). It holds code, branches and PRs only.                          |
| **Coding agent** | Any program that speaks ACP, such as Claude or Codex through their ACP adapters.                          |

## Words you need

| Word        | Meaning                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------- |
| Project     | One git repo that Agent OS knows. One row in the `projects` table.                                             |
| Requirement | What you want, in words plus a structured form. It starts as a `draft`. When `locked`, it never changes.       |
| Task        | One small piece of a requirement. One task gives one branch `agent-os/<task>` and at most one PR.              |
| Task facts  | What the planning agent says about a task: which files it `writes`, which contracts it `provides` and `needs`. |
| Number      | What people call a requirement (`REQ-3`) or a task (`TASK-12`). Each project counts from 1.                    |
| Contract    | A named thing that one task makes and another task uses, such as `service:RunLog` or `rpc:task.list`.          |
| Dependency  | Task B `needs` a contract that task A `provides`. So B waits until A is merged.                                |
| Conflict    | Two tasks touch the same files, or one changes what the other uses. They never run at the same time.           |
| Attempt     | One try of an agent at one task. A task can have more than one attempt.                                        |
| Claim       | A lock on a task while an attempt runs. It has a time limit (a lease) that the attempt renews.                 |
| Round       | One pass of the scheduler for a project: check the PRs, then start ready tasks.                                |
| Change      | One named state change, such as `task.claimed` or `task.done`. Every write to the state is a change.           |

## How one command travels

Every command goes the same way. If you know this path once, you can follow any command in the code.

```mermaid
sequenceDiagram
  actor You
  participant CLI as CLI command file
  participant RPC as RPC (protocol)
  participant H as Handler (daemon)
  participant UC as Use case service
  participant S as ProjectStateStore
  You->>CLI: agent-os req plan REQ-1
  CLI->>RPC: requirement.plan
  RPC->>H: PlanningHandlers
  H->>UC: Planning.planRequirement
  UC->>S: applyChange (one transaction)
  UC-->>H: result
  H-->>CLI: answer, or ApiError with a code
  CLI-->>You: what happened and the next step
```

1. **CLI command file** (`apps/cli/src/commands/<Command>.ts`) reads your words. It finds the project
   from your working folder.
2. **RPC** (`packages/protocol/src/<Group>Rpcs.ts`) is the typed contract between CLI and daemon.
3. **Handler** (`packages/daemon/src/<feature>/<Feature>Handlers.ts`) gets the call and calls one use case.
4. **Use case** (a service such as `Planning`) does the work. It calls other services through
   their interfaces.
5. **ProjectStateStore.applyChange** writes. One change is one SQLite transaction: it checks the
   rows, updates the tables, and adds one row to `history`. A crash leaves all or nothing. After
   the commit, an open GUI tab gets the change at once (`daemon.watch`).
6. If something fails, the error has a name (its tag), such as `RequirementNotLocked`. The RPC edge
   sends it as `ApiError` with `code` = that name. The CLI prints the next step for each code.

In Effect words: an interface is a `Context.Service`; the real code for it is a `Layer` in the
feature's `live/` folder. Tests give fake Layers instead.

## The journey

### Step 1. Check your tools

**You:** `agent-os doctor`

**System:** It looks for `git` and the agent adapters (`claude-agent-acp`, `codex-acp`)
and prints what is missing. It runs without the daemon.

**Code:** `commands/Doctor.ts`, `ToolProbe` (`lifecycle/`).

### Step 2. Make the home folder

**You:** `agent-os setup` (it asks yes or no; `--yes` for scripts)

**System:** It makes `~/.agent-os` with mode 0700 and writes a marker file `.agent-os-home`. Agent OS
writes nowhere else on your computer. If the folder has other files and no marker, setup refuses.

From the GUI: `agent-os open` starts the daemon in setup mode (`agent-os daemon run --setup`)
when there is no home folder, or one that is not ours. It keeps its socket, pid lock and log in a
private temp folder and serves only setup and the tool check to the GUI. The tab opens on "Welcome to Agent OS", which shows the folder and what goes in
it. A click on "Create the folder" is the same yes as the prompt (`setup.accept`). Then the same
process starts the full daemon, and the GUI tab keeps its session: it shows "Setting up" until the
full daemon answers, then the Setup page (`/setup`). For a folder with other files and no marker
(for example what an uninstall kept), the tab shows "Use this folder for Agent OS?" with what is in
it. "Use this folder" is the same yes as the adopt prompt of `agent-os setup`; it keeps the files.

**Code:** `commands/Setup.ts`, `commands/Open.ts`, `DeviceGuard`, `GuiSetup`, `SetupDaemonFolder` (`device/`),
`serveDaemonWithSetupMode` (`main/`).

### Step 3. Start the daemon

**You:** `agent-os open` (or `agent-os` with no command) to start it and open the GUI, or
`agent-os daemon start` for the daemon alone. Later `agent-os status`, `agent-os daemon stop` and
`agent-os daemon restart` (or "Stop" and "Restart" in the GUI's Settings; the GUI's restart,
`daemon.restartInNewProcess`, starts a new daemon process from the installed program on the same
port, and the tab signs in again and loads on its own).

**System:**

1. It checks that setup was done (`DeviceGuard.ensureReady`). If not: `HomeNotSetUp`.
2. It starts `agent-os daemon run` in the background and waits for the socket.
3. The daemon takes a process lock, so only one daemon runs (`Lifecycle.acquire`).
4. It opens the SQLite file. If the database needs a migration, it copies the file first
   (`agent-os.sqlite.before-<n>`), then migrates. If a newer agent-os already migrated it, the
   daemon does not start (`DatabaseFromNewerAgentOs`): install the newer agent-os, or go back to
   the copy made before that migration (the message gives the steps, and all changes after the
   copy are lost).
5. For each known project, it gives back the tasks that a crashed daemon left `claimed` or
   `running` (`task.released`), and removes the work trees of ended tasks. Then it starts one
   **project run machine** for the project (see step 9).
6. It starts the managed Gitea if it is stopped (`ForgeConnector.startConnectedForge`), in the background.
7. It listens for RPC calls on `~/.agent-os/daemon.sock`.
8. It listens for the local GUI on `http://127.0.0.1:<free port>`: a WebSocket at `/rpc` with the
   same handlers, less the forge token and the sign-in link. A tab gets in only with a one-time
   sign-in code (`gui.createSignInLink`), which it swaps for a session token (see
   [gui.md](gui.md)). Any other path gets a file of the built GUI: from inside the binary, or
   from the folder in `AGENT_OS_GUI_FILES` when it is set.
9. `agent-os open` then asks the daemon for a sign-in link over the Unix socket
   (`gui.createSignInLink`). It writes a small page (mode 0600) in the private temp folder that
   sends the browser on to the link. It opens that page as an app window (no address bar, no
   tabs, like a desktop app) in the first Chromium browser it finds: Chrome, Edge, Brave or
   Chromium. With none of them, it opens the page in the default browser with `open` (macOS) or
   `xdg-open` (Linux). So the code is never on a command line, where other users could read it. With no
   browser, it prints the link: it works once, in the next minute.
10. When the setting `alerts.desktop` is `on`, it shows an OS notification for each event that
    blocks work: a question from an agent, a plan that waits for approval, and a tool call that
    waits for an answer (`DesktopAlerts`, see [gui.md](gui.md)). By default the user has not
    chosen yet, and nothing shows.

The daemon writes what it does, and each error with its full cause, to `~/.agent-os/daemon.log`: the
main events of each project, calls that failed, and when it starts and stops. It hides secrets. It
deletes lines older than the setting `log.keptForMinutes` (30 minutes by default; "Keep logs for" in
Settings). In the GUI, the terminal button beside the device name shows the log live. See
[daemon-log.md](daemon-log.md).

On stop, the daemon first stops all running attempts and gives their tasks back, then exits.
`daemon restart` is stop, then start.

**New agent-os binary:** the commands that call the daemon (all but `setup`, `daemon`, `status`,
`doctor` and `git-credential`) first compare the daemon's version (`daemon.status`) with their own.
If they differ, the command says so, restarts the daemon, and then runs. Two commands at the same
time are fine: the second one waits for the stop and uses the daemon that the first one started.
So after an upgrade you run your next command as usual. There is no `agent-os upgrade` yet: put in the new binary. Run the
install line of the [README](../README.md) again (`install.sh` gets the latest GitHub Release), or
build it with `cd apps/cli && bun run build`. The check works only when `VERSION` changes. The
`release` workflow (run by hand) builds it into each binary; a build from source says `0.0.0`.

**Code:** `commands/Daemon.ts` (also `restartDaemonOfOtherVersion`), `commands/Open.ts`, `Root.ts`, `DaemonProcess`, `GuiLauncher`, `Lifecycle` (`lifecycle/`), `main/DaemonMain.ts`
(this file joins all Layers together), `DaemonServerWebSocket` (`rpc/`), `GuiSignIn`, `BrowserOpener` (`gui/`), `DesktopAlerts` (`alerts/`), `DaemonLog` (`log/`).

### Step 4. Connect a forge

**You:** `agent-os forge setup` (managed local Gitea), or `--url <url>` for your own Gitea.

**System:** In managed mode it downloads and starts a local Gitea binary, makes a user and a token, and checks that
the token works. It saves the connection in the `forge` table. It saves the token in your OS
keychain, never in the database, a log or a command line. The managed Gitea stops when the daemon stops.

In the GUI, the Setup page (`/setup`, also "Set up a forge" in Settings) does steps 4 and 6 with one
press. It lists git, the forge and the coding agents, and says what is ready. You pick the
forge ("Managed Gitea", or "My own Gitea" with its address and a token), the agents and desktop
alerts, then press "Install" (`computerSetup.install`). Agent OS installs git on
a Mac, downloads and starts the managed Gitea, and adds the agents. The page shows what it does now
(`computerSetup.watch`). The install runs in the daemon, so a closed window does not stop it. Agent OS
never signs in for you. For an agent with no login, the page shows the command (such as
`claude auth login`) to run in a terminal, with a link to install that program. It sees the login on
its own.
The computer is ready only when one agent is installed, starts and is signed in.

While the GUI is open, the daemon looks every 10 seconds. If the managed Gitea
stopped, it starts it again on its own (`startForgeIfItStopped`), and the sidebar says so. Full rules: [setup.md](setup.md).

**Code:** `commands/Forge.ts`, `ForgeConnector`, `LocalForge`, `ForgeHealthCheck`,
`ForgeConnectionStore` (`forge/`), `SecretStore` (`secrets/`). Full rules: [forge.md](forge.md).

### Step 5. Add your repo as a project

**You:** in your repo, `agent-os init`

**System:**

1. It finds the repo root and checks that there is a commit and a branch.
2. It checks that a forge is connected.
3. It makes a private repo with the same name on the forge. If the name is taken, it suggests a
   free one and asks you.
4. It saves the project in the `projects` table.
5. It pushes your current branch to that repo. It never forces. Your repo gets no git remote: Agent OS
   gives git the URL each time. It only saves the project ID in the repo's git data, so that a moved
   folder finds its project again.

Each step saves its result first, so `init` again continues from where it stopped.

In the GUI, press "Add a project" (or + next to "Projects" in the sidebar). While something from
steps 1 to 6 is missing, that press goes to the Setup page first. The folder picker lists your folders
(`device.listFolders`, read-only, 100 at a time as you scroll), by name, git repos marked. For the folder you are in, the
daemon says what adding it would do (`project.folderUse`, read-only). You go into the folder you want and
press "Use this folder". A folder that is already a project shows its icon and name, and you
cannot pick it again. In a folder inside a repository, the dialog offers to open that repository.
It can be a plain folder: the picker says that Agent OS makes it a git repo when you add it (`makeRepositoryAndFirstCommitIfMissing`):
`git init` on `main` and a first commit of its files, without files in `.gitignore` or files that
look like secrets (`.env`, keys). A folder inside another repo, a folder that holds repos, or one
with more than 20,000 files stays as it is, and the dialog says why. You pick the name, an icon and a color; "Add project" runs the
same `project.init`, which saves the look with the new project. If the
name is taken, the free name goes in the field for you to add again. The sidebar shows the new
project at once (`ProjectListChanged` on `daemon.watch`); a press on it opens the project's page,
with its requirements, tasks, activity, permissions and settings in tabs. Its Settings tab can change the look later, or forget the project (`project.forget`). The same tab shows the install and check commands that Agent OS found in the project (`project.commands`); no command runs until you press "Confirm commands" (`project.confirmCommands`).

**Run your app.** At the right of the project's name, press **Run** to start your app on your
computer. No agent is used: Agent OS reads your files (a `dev` script in `package.json`, a compose
file, `Makefile` and more). The first time, it shows the command so that you can change it. While the
app runs, you see **Open**, its output, and **Stop**. The button stays hidden while no command is
known, such as in an empty project; it shows once a finished requirement adds one. You can change the
command in the project's Settings tab.

**Code:** `commands/Init.ts`, `Projects`, `ProjectRegistry`, `AppRunCommands`, `AppRuns`
(`project/`), `ForgeApi`, `Git`. Full rules: [projects.md](projects.md).

### Step 6. Add a coding agent

**You:** `agent-os agent add claude` (or `codex`, or any ACP command with `--command`)

**System:** It starts the adapter once and does the ACP handshake to prove it works. It saves the
agent in the `agents` table. The first agent is the default. Agent OS never holds the agent's login.

When the adapter is missing, Agent OS can install it for you: the CLI asks yes or no (with no
terminal, add `--install-adapter`), and the GUI asks "Install the Claude Code adapter?" first. Agent OS then downloads
it from npm into `~/.agent-os/tools` with its own Bun, and adds the agent. No admin rights.

In the GUI, the Setup page adds the agents you pick (see step 4), and Settings adds one later.

Each agent also keeps which model you want (Auto, the agent's own choice, or one model; Auto is the default) and the
highest reasoning effort. You choose them under the agent in Settings. `agent.modelOffer` asks the agent which models and efforts it has (it starts the agent,
sends no prompt, so it costs nothing; the GUI asks each agent when it opens); `agent.changeModelSettings` saves your
choice. Each session (chat, planning, a task attempt) uses them. With Auto, planning gets the
best model, and a task gets the model of how hard it is: light, everyday or best. When a
task failed before, or its PR came back, the next attempt goes one tier up. A pause does not count. The effort never goes above your limit, also with the
agent's own choice. The limit starts at Medium: High only runs when you choose it. The daemon log says which model and effort each session runs. Rules:
[plans/model-routing.md](plans/model-routing.md).

`agent.planLimits` asks an agent how much of your subscription is used and when each limit resets, also
with no prompt. The GUI's Usage page shows it: [spending.md](spending.md#plan-limits).

The daemon keeps the last models and plan limits of each agent. The GUI shows them while it asks the
agent again; saved plan limits say how old they are.

**Code:** `commands/Agents.ts`, `Agents`, `AgentAdapters`, `AgentRuntime` (`agent/`). Full rules:
[agents.md](agents.md).

### Step 7. Say what you want

**You:** `agent-os req add "Add login with email"`, then `agent-os req chat <id> "<more>"` as many
times as you like. `<id>` is the number that `req add` prints, such as `REQ-3`.
`agent-os req log <id>` shows the chat. In the GUI: say it in the chat on the
project's Home (see "The chat with a project" below), or press "New requirement" on the
Requirements tab. The new draft opens in its panel, and your text is the first message
(`requirement.add`, then `requirement.chatTurn`). A draft that has no messages gets its first turn
when its panel opens.

**System:** For each turn:

1. It stores your message (`requirement.message`).
2. It starts the default agent in your repo with **read-only** access: it can read and search files, but not
   change them. With Codex, an MCP tool that your Codex config approves can still change them.
3. The agent continues its session of the last reply, so it gets only your new message. In a new
   session it gets the instructions and the whole chat so far. It must reply in a fixed shape
   (`RefinementTurn`: a reply, and maybe a structured form).
4. While the agent writes, the reply so far goes to the caller (`requirement.chatTurn` streams
   `AgentWritingReply`). The GUI shows it as it grows; the CLI waits for the end.
5. It stores the agent's reply. If there is a structured form, it stores that too
   (`requirement.shaped`), then sends `ChatTurnFinished` with the turn.
6. It stops the agent.

If the agent has no login, the turn stops with `AgentAuthRequired`. Your message stays in the chat.
Run the agent's own command in a terminal (such as `claude auth login`; the GUI shows it), then send your message again.
Agent OS never signs in for you: a vendor does not let another app offer its login.
If the agent reached its usage limit, the turn stops with `AgentUsageLimitReached`. Send your message again after the limit resets.

The daemon keeps no agent running between turns. It saves which session to continue
(`RequirementChatSessions`), so the agent does not pay to read your chat and code again. If the
agent cannot continue the session, a new one starts from the stored chat. You see no difference.

**In the GUI you can also** give the requirement another name (the pencil in its panel, or "Rename"
behind the three dots of its row: `requirement.rename`). Only people see the name: the chat and the
text that the agent gets stay. If you no longer want a draft, press "Discard draft" (same places,
`requirement.discardDraft`). It asks first. Then the draft is `discarded` and leaves your lists.
You can also choose the model and the highest reasoning effort for this one requirement (the two
selects beside the agent's icon in the "New requirement" box, which `requirement.add` saves with
the text, and in the reply box of a draft's panel: `requirement.changeModelChoice` and
`requirement.changeEffortLimit`). The models are Auto, the agent's own choice, and each model that the
agent offers. Until you choose, the requirement uses the agent's settings from Settings. Your choice
counts for its chat, its planning and its tasks, also an effort above the agent's limit. One model
stays the same model on a retry. A session that runs keeps its model and effort; the next one uses
the new choice. The "New requirement" box and the box of the project chat keep your two choices in
this browser, for each project.

**Code:** `commands/Requirements.ts`, `RequirementRefinement`, `Requirements` (`requirement/`).

### The chat with a project

**You:** write in the box at the bottom of the project's Home. Ask where the project is, or say what
you want. The CLI has no such chat.

**System:** The default agent answers (`projectChat.send`), read-only, with the facts of the project
and the tools of Agent OS. The reply shows as the agent writes it (`projectChat.watchReply`). The
tools read the requirements, tasks, logs, activity, usage, settings and permissions. One tool starts
a draft requirement (`start_requirement`), and the draft keeps your words. The chat shows the draft
as a row. When the reply made one draft and your box is empty, that draft's panel opens. While the agent
writes, the send button is a stop button that stops the reply. When a reply fails or you stop it, your message stays,
and "Try again" (`projectChat.tryReplyAgain`) answers it. The chat stays when you close the app
(`projectChat.messages`). Details: [project-chat.md](project-chat.md).

The agent can rename a requirement and pause the work at once. It pauses only when you ask, and the
chat then shows "Work is paused." with "Resume". Every other change is a card (`ProposalCards`): a
setting, the autonomy level, an answer to a tool call, "Lock and plan", a plan approval, cancel,
discard, try again, resume, or run the app. Code writes the card from the project's state. Nothing
changes until you click (`projectChat.confirmCard`), and "Not now" declines it
(`projectChat.declineCard`). The click does what the button on the normal page does. When the subject
of the card changed before your click, the card says so and nothing changes. When the change fails,
the card shows why and you can click again.

The project also tells you news there on its own, with no agent (`ProjectAnnouncements`): a
requirement is done, every requirement is done (with "Run"), a task failed (with "Try again"), and an
error paused the work (with "Resume" and the fix). A button shows only while it still helps. A restart
of Agent OS repeats no message; when an error pauses the work again after it, that is told again.

What waits for you stays in the rows above the box. A tool call that an agent waits on has "Allow once"
and "Deny" in its row (`permission.answer`, once).

### Step 8. Lock the requirement

**You:** `agent-os req lock <id>`. In the GUI, "Lock and plan" in the requirement panel does this
step and step 9 (`requirement.lock`, then `requirement.plan`). The panel
then says that the agent plans the tasks, also when you close it and open it again. If planning
fails, it shows the reason and "Plan again", which tries step 9 again.

**System:** It sets the status to `locked` (`requirement.locked`). This works only on a draft that
has a structured form; else `NotStructured`. A locked requirement never changes. To change it, see
step 12.

**Code:** `RequirementRefinement.lock`. Full rules: [requirements.md](requirements.md).

### Step 9. Plan it into tasks

**You:** `agent-os req plan <id>`. Then `agent-os tasks` to see them. In the GUI, the requirement
panel says how many tasks are planned and has "See the tasks". On
any other page, a notice says that the tasks are planned, or that planning failed.

**System:**

1. It locks the project for planning, so two plans do not run at once (else `PlanInProgress`).
2. It checks that the requirement is `locked` (else `RequirementNotLocked`).
3. It reads the open work: unfinished tasks of other requirements.
4. **Small work needs no planning agent.** When the chat agent said in the structured form that the
   whole requirement is one small change (at most 3 files), the form becomes the one task
   (`onlyTaskOfSmallWork`). Not for a change of an older requirement, and not while an open task makes or
   changes something that this work may need. Else it asks the default agent, with read-only access, for a list of tasks with their facts
   (`PlanDraft`). Each task also says how hard it is: `small`, `usual` or `hard`.
5. **Code, not the agent, makes the graph.** `TaskGraph.deriveDependenciesAndConflicts` finds the
   dependencies (B needs what A provides) and the conflicts (same files). It checks the rules V1 to
   V8: for example, no loop, and each need has one provider. A bad plan goes back to
   the agent once, in the same session, with the rule it breaks. If it is still bad: `InvalidPlan`, and
   nothing is stored.
6. It gives each task an ID and a number (`TASK-12`) and stores all tasks and edges in one transaction (`task.planned`,
   `task.edge.added`). The requirement becomes `planned`. If the project is **Careful**, the same
   transaction makes it `waiting_for_approval` (`requirement.plan.approval.asked`).
7. It wakes the scheduler of the project. Work starts now, except at Careful: no task starts
   until you press "Approve plan" in the requirement panel (`requirement.approvePlan`,
   `requirement.plan.approved`). To turn the plan down, cancel or change the requirement.

The plan runs in the daemon, so it goes on when you close the tab. While it runs, and when it failed,
the daemon can say so at any time (`requirement.planningProgress`). A cancel of the requirement stops
the agent. An agent that does not answer for 30 minutes is stopped, and the plan fails.

**Code:** `PlanningHandlers.ts`, `Planning` (`PlanningLive`, `approvePlan`), `Planner` (`PlannerAgent`),
`domain/TaskGraph`. Full rules: [planning.md](planning.md).

### Step 10. Tasks run on their own

**You:** nothing. To watch: the project's Tasks tab in the GUI (as a list, or as a board with a column for each status; its search finds a task by number, name, status or requirement), or `agent-os tasks`, `agent-os logs <task>`,
`agent-os scheduler`.

**System:** Each project has one **project run machine**. It is an XState machine with 3 states:

```mermaid
stateDiagram-v2
  direction LR
  [*] --> CheckingPullRequestsAndStartingReadyTasks
  CheckingPullRequestsAndStartingReadyTasks --> WaitingForWork: round done
  CheckingPullRequestsAndStartingReadyTasks --> CheckingPullRequestsAndStartingReadyTasks: woken during the round
  WaitingForWork --> CheckingPullRequestsAndStartingReadyTasks: Wake, Resume, or review.pollSeconds passed
  CheckingPullRequestsAndStartingReadyTasks --> Paused: Pause, DeviceProblem, forge access lost
  WaitingForWork --> Paused: Pause, DeviceProblem
  Paused --> CheckingPullRequestsAndStartingReadyTasks: Resume
```

- **CheckingPullRequestsAndStartingReadyTasks:** one round runs
  (`checkPullRequestsThenStartReadyTasks`). First it checks the PRs (step 11). Then it starts
  ready tasks. If a `Wake` comes during the round, one more round runs right after, so no wake is lost.
- **WaitingForWork:** it waits for a `Wake` (plan stored, attempt ended), or for
  `review.pollSeconds` (30 by default).
- **Paused:** no rounds. You paused it (`agent-os scheduler pause`), or a device problem happened,
  such as an agent that needs a login, or the forge token is gone. No new agent starts. After a device
  problem, an agent that already works finishes its task; when you pause, it stops. When a problem
  pauses the project, the GUI shows a notice on any page, and "See why" opens the project's Tasks tab.

**Which tasks are ready?** A task is ready when all of these are true:

- It is `planned`.
- Its requirement does not wait for you to approve the plan (Careful).
- Every task that it depends on is `done` (merged).
- No open question names it.
- No running task has a conflict with it.
- No older ready task has a conflict with it (so the older one goes first).

The round claims ready tasks while fewer than `execution.parallel` attempts run (2 by default).
Each claim starts one **attempt** in the background, outside the machine.

**One attempt** (`TaskRunner.runAttempt`):

1. It makes a git worktree of your clone on branch `agent-os/<task>`, in
   `~/.agent-os/work/<project>/<task>/` (`TaskWorktrees.prepare`). Your own folder is not touched.
2. It runs the install command of the project in the worktree, if you confirmed one (`project.confirmCommands`).
   If the install fails, the agent gets the last lines of it. Until you confirm the commands of a project, Agent OS
   runs none, and the agent installs and tests on its own.
3. It starts the agent in the worktree with **workspace-write** access, and records `task.started`.
   Claude Code works alone in a task: it starts no other agents, also not the subagents of your
   project. Your skills and MCP servers still work.
   Each tool call the agent asks for is answered in code (`decideToolCall`): reading and work in
   the worktree are allowed, a rule you gave decides next, and anything else (network access, for
   example) waits for your answer under "Agents wait for your answer" on the Permissions tab (a row on Home opens it). The
   agent waits too. At Hands-off, network access needs no question. Rules:
   [permissions.md](permissions.md).
4. It renews the claim (heartbeat) while the agent works and while a command runs. If the claim is lost, the attempt stops.
5. It sends the task, its facts and its acceptance criteria. The agent writes code. It does
   not commit or push. For a PR with a conflict, Agent OS first merges the base branch into the
   worktree, and the agent gets only the names of the files with a conflict. The agent can get a
   token from `agent-os git-credential` only while this device holds the claim.
6. The agent ends with a fixed answer (`RunOutcome`): `changed`, `no-change` or `failed`, one line
   per criterion, and a PR title.
7. The runner commits the work and pushes the branch, also when the agent gave up. So the next
   attempt can go on from it. New files that look like secrets (`.env`) stay out, and the PR says so. Then it checks the
   answer, and that every changed
   file is inside the task's `writes`. A small extra file is allowed if no other running task holds
   it (`task.footprint.grown`).
   Last, it runs the checks that you confirmed for the project, such as `bun run test`. Rule D13: [execution.md](execution.md).
   A small mistake (a wrong answer format, a conflict that is still open) or a failed check goes back to the agent once, in
   the same session. This costs much less than a new attempt. Rule D12: [execution.md](execution.md).
8. It removes the worktree. Every line the agent sent is in a run log file
   (`~/.agent-os/runs/<project>/<task>/<attempt>.jsonl`).

**How the attempt ends:**

| What happened                                | Change                | Next                                                 |
| -------------------------------------------- | --------------------- | ---------------------------------------------------- |
| Code changed, all criteria met, checks pass  | `task.verified`       | A PR opens in the next round (step 11)               |
| Nothing to change, criteria met              | `task.done`           | Dependents can start                                 |
| Agent said failed, or a check did not pass   | `task.failed`         | You choose "Try again" (below)                       |
| The attempt used as many tokens as its limit | `task.failed`         | You choose "Try again" (below)                       |
| Agent start or protocol error                | `task.attempt.failed` | Tries again; the third failed attempt fails the task |
| The agent reached its usage limit            | `task.released`       | Tasks start again on their own when the limit resets |
| Device problem (no login, git, disk, forge)  | `task.released`       | The project pauses with the reason                   |
| You paused, or the daemon stopped            | `task.released`       | Starts again later                                   |

**The attempt reached its token limit.** One attempt may use 5 million tokens by default, not counting what the
agent reads from its cache (setting `execution.attemptTokenLimit`, a number or `noLimit`; change it with
`agent-os settings set`). Both agents report tokens for each model call, so the limit also stops an attempt that is
still working. The agent stops and the task fails with a note that says so. The unfinished work is kept on the
branch, unless a merge was open. "Try again" starts a new attempt from that work.

**The agent reached its usage limit.** No task starts in any project until the limit resets. The PRs are
still checked and merged. Then the tasks start on their own. The Tasks tab and `agent-os scheduler` say
when. "Try now" (or `agent-os scheduler resume`) does not wait. Rules: [execution.md](execution.md).

A `task.failed` also gives a notice on any page of the GUI. "See why" opens the task.

An attempt that stops before its end (a pause, the usage limit, an agent error) leaves its unfinished work on
the branch. The next attempt goes on from it.

**A task failed: what now?** Press "Try again" on the Tasks tab or in the task's panel, or run
`agent-os tasks retry TASK-12`. The same task is planned again (`task.retried`). The agent goes on from the work on its
branch, knows why the last attempt failed, and has 3 attempts again. If you closed the PR, it opens again. Tasks that
wait for the failed one stay planned, and start after it merges. If the task fails again for the same reason, change
the requirement (step 12).

**Code:** `execution/live/ProjectRunMachine.ts` (the machine), `execution/live/SchedulerLive.ts`
(starts machines, runs rounds and attempts), `execution/live/TaskRunnerLive.ts` (one attempt),
`TaskWorktrees`, `RunLog`, `Settings`. Full rules: [execution.md](execution.md).

### Step 11. Review and merge

**You:** nothing. You can review in the forge. "Request changes" sends the task back to the agent.
`agent-os settings set review.merge manual` (or "Who merges" in the GUI's Settings) lets you merge by hand. A project at the Careful level
always waits for you to merge.

**System:** At the start of each round, `PullRequestSync.syncPullRequests` does at most one step for
each task:

1. **`verified` task:** it looks for a PR on the branch first (so a crash never opens two). If none,
   it opens one with the agent's title and summary. It records `pr.linked`. The task is `in_review`.
2. **`in_review` task:** it reads the PR facts from the forge and checks M1 to M6:
   PR open and up to date, no merge conflict, required checks green, task is `in_review`, no
   "request changes", no open question.
   - All pass: it squash-merges the PR, records `task.done`, and deletes the local branch.
   - Base branch moved, no conflict: it asks the forge to rebase the PR, then waits for checks.
   - Conflict, failed check, or changes asked: it sends the task back (`task.rework.needed`). The
     task goes back to `planned` and keeps its branch and PR. The next attempt gets the reason, and
     the last lines of the CI log for a failed check.
     After 3 rework rounds, the task fails. For a conflict that the merge solves by itself (no file
     in conflict, no other problem), Agent OS runs the install command and the checks that you confirmed.
     If they pass, no agent runs: Agent OS commits and pushes the merge. If one fails, an agent starts and
     gets the failure.
   - Checks pending, or merge is `manual` (or the project is Careful): it waits.
   - A person merged the PR: `task.done`. A person closed it: `task.failed`.
3. **`discarded` task with an open PR:** it closes the PR with a comment (`pr.closed`).

Then the same round starts the tasks that the merge made ready.

**Where is the merged code?** On the forge, and in your own folder. Each time a task merges, Agent OS
moves your open branch forward to the merged code (`project.getMergedCode`), also when the GUI is
closed. Work that you did not commit stays. Your folder does not change when a file is in the way,
when another branch is open, or when you have commits of your own. Then the project's Tasks tab says
why, and gives the git command if one helps. When you come back to the tab, it tries again.

The decision is pure code: `mergeProblems(facts)` lists what fails, and `nextReviewStep` picks one
step. `PullRequestSync` only reads the facts and does the step.

**Code:** `execution/live/PullRequestSyncLive.ts`, `domain/Review.ts`, `domain/MergeProblems.ts`,
`ForgeApi`. Full rules: [review.md](review.md).

### Step 12. Change or cancel a requirement

**You:** `agent-os req change <id> "<what is different>"`, chat, then `agent-os req lock <new id>`.
Or `agent-os req cancel <id>`. In the GUI, the requirement panel of a locked requirement has a
"What should change" box in the place of the chat, and "Cancel requirement", which asks first.

**System:**

1. `req change` makes a new draft that `replaces` the old requirement. The old work goes on. In
   the GUI, the box that changes it also sets the new draft's model and effort (`modelChoice`,
   `effortLimit`); they start with the old one's choices.
2. When you lock the new draft, the old requirement's unfinished tasks become `discarded`, and the
   old requirement becomes `replaced`. Tasks that are `done` or `failed` stay as they are.
3. A running agent of a discarded task stops at its next heartbeat. The PR sync closes its PR.
4. `req plan <new id>` plans again. The planner sees what the old requirement already finished,
   and must give again any contract that other tasks still wait for (rule V8).

`req cancel` discards the unfinished tasks and sets the status `cancelled`. It refuses if a task of
another requirement still waits for this one.

**Code:** `ChangeManager` (`planning/`), `RequirementRefinement.lock`. Full rules:
[requirements.md](requirements.md).

### Step 13. Remove Agent OS

**You:** `agent-os uninstall`. It shows what goes, and you type `uninstall` to go on (`--yes` for
scripts). `--remove-forge` also deletes the forge data.

**System:**

1. It stops the daemon, if it runs. Running agents stop.
2. In each project clone, it deletes the git refs under `refs/agent-os/` (and the git remote
   `agent-os` that an older version added). Your branches and your files stay.
3. It removes the forge token from the OS keychain, and stops/removes the local Gitea binary.
4. It removes `~/.agent-os` (only if the marker shows that Agent OS made it), but keeps
   `~/.agent-os/forge`: the code and PRs of the managed forge. With `--remove-forge` that goes too.
5. In each project clone, git forgets the task work trees, which were in `~/.agent-os/work`.
6. It lists each step that did not work, with what to do by hand. The other steps still run.

To use a kept forge again: `agent-os setup` (agree to use the folder), or `agent-os open` and "Use
this folder", then `agent-os forge setup` (or the forge step of the Setup page).
It starts the local Gitea process on the kept data.

**Code:** `commands/Uninstall.ts`, `Uninstaller` (`uninstall/`), `DeviceGuard.removeHome`,
`LocalForge.remove`, `Git.deleteRefsOfAgentOs`.

## Life of a task

```mermaid
stateDiagram-v2
  [*] --> planned: req plan
  planned --> claimed: a round claims it
  claimed --> running: the agent session opens
  running --> verified: code pushed, checks pass
  running --> done: no change needed
  verified --> in_review: PR opened
  in_review --> done: PR merged
  in_review --> planned: sent back to the agent
  claimed --> planned: released
  running --> planned: released
  running --> failed
  failed --> planned: you try it again
  in_review --> failed: PR closed, or too many rework rounds
  planned --> discarded: requirement replaced or cancelled
```

Any unfinished task can become `discarded`, not only a `planned` one. `done`, `failed` and
`discarded` are final: the system does not change them again (only `pr.closed`). You can try a `failed` task again.

## What the agents cost

Each time an agent works for you (a chat reply, a plan, an attempt of a task), Agent OS saves how
many tokens it used, what it cost, and the model and effort it ran with. A failed attempt counts too. The numbers come from the agent.
Claude Code gives an estimate in US dollars at API prices: with a subscription, that is not what you
pay. Codex gives tokens and no cost. The daemon answers `spending.overview` and
`spending.ofProject` from the `agent_runs` table. The GUI's Usage page shows it: under "Limits" what is left of
your plan with each agent, and under "Tokens" the tokens, what each merged task and the failed attempts used, a chart by day or month, and which projects, agents and
requirements used the most. It shows money only when no agent that gave a cost has a plan. The GUI
also shows the tokens beside each requirement and task; on hover, where they went (chat, planning, tasks, or each attempt). A task's detail also shows the model and effort
that its current attempt runs with. Details: [spending.md](spending.md).

## Questions you may ask

| Question                             | Answer                                                                                                                                                                                   |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where is the state?                  | One SQLite file, `~/.agent-os/agent-os.sqlite`. Tables: [state.md](state.md).                                                                                                            |
| Who changes the state?               | Only `ProjectStateStore.applyChange`, one transaction per change, with one `history` row.                                                                                                |
| What does Agent OS write in my repo? | The merged code, on your open branch (step 11), and git refs under `refs/agent-os/`, which `git branch` and `git remote` do not show. Agents work in worktrees under `~/.agent-os/work`. |
| What if the daemon crashes?          | At the next start, its tasks go back to `planned`. A merged PR is seen at the next round.                                                                                                |
| What if the forge is down?           | Agents keep working. The PR check tries again in the next round. While the GUI is open, Agent OS starts a stopped managed forge again.                                                   |
| Why did my project pause?            | `agent-os scheduler` or the project's Tasks tab says why, and which task met the error. Fix it, then resume (CLI or GUI).                                                                |
| How do I see what an agent did?      | `agent-os logs <task>` (`-a <n>` for an older attempt), or the project's Tasks tab: the row shows the newest step, a press shows all.                                                    |
| Something failed. Where do I look?   | The GUI's terminal button beside the device name, or `~/.agent-os/daemon.log` ([daemon-log.md](daemon-log.md)).                                                                          |
| Where are the questions for me?      | `agent-os discuss`, or a row on the project's Home in the GUI: it opens the requirement panel, where you answer. Nothing opens questions yet; the code is ready.                         |
| Where do I see all my requirements?  | `agent-os req list`, or each project's Requirements tab in the GUI (one list; "Group by status" groups it by what happens next; its search finds one by number, name or state).          |
| What do my agents cost?              | The GUI's Usage page: how much of each plan is used, and the tokens. With an API key, also the agents' own estimate of the cost.                                                         |
| Why does a task wait for me?         | Its agent asked for a tool call that no rule allows, such as network access. Press "Allow once" or "Deny" in its row on Home, or choose a longer answer on the Permissions tab.          |
| How do I let agents do more?         | Pick Hands-off in Permissions, or answer "Always allow" once. Revoke takes a rule back.                                                                                                  |

## Where to look in the code

| Step               | CLI file (`apps/cli/src/commands/`)      | RPC group (`packages/protocol/src/`)           | Daemon feature (`packages/daemon/src/`) |
| ------------------ | ---------------------------------------- | ---------------------------------------------- | --------------------------------------- |
| Check tools, setup | `Doctor.ts`, `Setup.ts`                  | none (no daemon)                               | `lifecycle/`, `device/`                 |
| Daemon             | `Daemon.ts`, `Status.ts`                 | `DaemonCoreRpcs`                               | `lifecycle/`, `main/`                   |
| Daemon log         | none                                     | `DaemonLogRpcs`                                | `log/`                                  |
| Forge              | `Forge.ts`                               | `ForgeRpcs`                                    | `forge/`, `secrets/`                    |
| Project            | `Init.ts`, `Projects.ts`                 | `ProjectRpcs`                                  | `project/`, `git/`                      |
| Agent              | `Agents.ts`                              | `AgentRpcs`                                    | `agent/`                                |
| Requirement        | `Requirements.ts`, `Discuss.ts`          | `RequirementRpcs`, `RequirementRefinementRpcs` | `requirement/`                          |
| Plan, change       | `Requirements.ts`, `Tasks.ts`            | `PlanningRpcs`                                 | `planning/`                             |
| Run, review, merge | `Scheduler.ts`, `Logs.ts`, `Settings.ts` | `SchedulerRpcs`, `TaskRpcs`, `SettingsRpcs`    | `execution/`, `settings/`               |
| GUI sign-in        | none yet                                 | `GuiSignInRpcs`                                | `gui/`, `rpc/`                          |
| GUI live updates   | none                                     | `ProjectStateRpcs`                             | `state/` (`DaemonEvents`)               |
| GUI repo picker    | none                                     | `DeviceRpcs`                                   | `device/` (`FolderBrowser`)             |
| Permissions        | none                                     | `PermissionRpcs`                               | `permission/` (`Permissions`)           |
| What agents cost   | none                                     | `SpendingRpcs`                                 | `spending/` (`Spending`)                |
| All state writes   |                                          |                                                | `state/` (`ProjectStateStore`)          |
