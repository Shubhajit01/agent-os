# Computer setup

What a computer needs before the first project, and how Agent OS installs it after one yes. Code:
`packages/daemon/src/setup`, `packages/domain/src/ComputerSetup.ts`. The home folder comes first and
is not part of this page: see [overview.md](overview.md).

## Parts and agents

| Line           | `Ready` when                                                                                        | `Install` does                                                           |
| -------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `git`          | `git --version` works                                                                               | macOS: opens Apple's installer                                           |
| `forge`        | A forge is connected and accepts the token                                                          | Managed: downloads and starts local Gitea. External: checks URL & token. |
| each **agent** | It is added (`agents` table), it starts, and it has a login. `claude` and `codex` are always listed | Installs its adapter, starts it once, adds it. It does not sign in       |

`computerIsReady`: every part and at least one agent are `Ready`.

```mermaid
stateDiagram-v2
  direction LR
  Missing --> InProgress: install
  Stopped --> InProgress: install, or on its own while a tab watches
  InProgress --> Ready
  InProgress --> Failed
  InProgress --> Missing: stopInstall
  Failed --> InProgress: install
  Ready --> Stopped: Gitea quits
  Ready --> SignedOut: the agent lost its login
  SignedOut --> Ready: the user signs in
```

`Missing` has `canInstall`, and `Stopped` has `canStart`. Both are false when only the user can do it:
on Linux, git needs admin rights, which Agent OS never asks for.

## A stopped managed forge starts again on its own

The managed forge can stop while the GUI is open. While a tab watches, each look
(every 10 seconds) also starts what stopped (`startForgeIfItStopped`). The user presses nothing.

- It needs a connected managed forge. It never connects another forge.
- After a failure, the line is `Failed` with the reason, and the next try comes after 1 minute.
- "Stop the install" also stops this. It starts again after the next install, or after the forge was
  ready again.
- Agent OS cannot start the user's own Gitea. It sees when it answers again.

## The RPCs

- `computerSetup.watch` streams the setup now, then each change. While a tab watches, the daemon looks
  at the computer again every 10 seconds, so it also sees a managed forge that quits.
- `computerSetup.install` (`SetupChoices`: `forge`, `agents`) answers at once. git, each agent, and
  the forge install at the same time in the daemon. A failure stops only its own
  line. A line that installs already goes on.
- With no `forge` in the choices, the connected forge stays, and a managed one starts again. With the
  user's own forge, Agent OS connects to it without starting a local Gitea binary.
- `computerSetup.stopInstall` stops all installs. Finished lines stay.

Nothing is stored: the state comes from the computer, and the progress is in daemon memory.

## The sign-in of an agent

An agent with no login refuses each message, so it is not `Ready`. The daemon asks it with
`AgentRuntime.signInState` (ACP `auth/status`; no prompt, so no cost). It trusts a login for 5
minutes; it asks an agent with no login at each look, so a login from a terminal also counts. An
agent that has no `auth/status` counts as signed in. An agent that does not start is `Failed`.

Agent OS never signs in: Anthropic does not let a third-party app offer claude.ai login, and the same
rule is used for every agent. The GUI shows the command of the preset (`signIn.command`) for the
user's terminal, and a link to the install page of that program (`signIn.installPage`), because an
adapter alone does not put `claude` or `codex` on the PATH. An agent with no preset says to sign in
with its own program. The next look (at most 10 seconds) sees the new login.

## git on macOS

A Mac has a `/usr/bin/git` file from the start, but it works only with Apple's command line tools. So
`ToolProbe` asks `xcode-select -p` before it runs that file. `GitInstallerLive` runs
`xcode-select --install`, the user finishes Apple's window (`FinishTheGitInstaller`), and Agent OS
waits until git runs.
