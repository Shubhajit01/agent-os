# Computer setup

What a computer needs before the first project, and how Agent OS installs it after one yes. Code:
`packages/daemon/src/setup`, `packages/domain/src/ComputerSetup.ts`. The home folder comes first and
is not part of this page: see [overview.md](overview.md).

## Parts and agents

| Line           | `Ready` when                                                                                        | `Install` does                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `git`          | `git --version` works                                                                               | macOS: opens Apple's installer                                                  |
| `docker`       | A Docker engine answers (Docker Desktop, OrbStack, Colima)                                          | macOS: installs Docker Desktop, or starts it                                    |
| `forge`        | A forge is connected and accepts the token                                                          | Starts and connects the managed Gitea                                           |
| each **agent** | It is added (`agents` table), it starts, and it has a login. `claude` and `codex` are always listed | Installs its adapter, starts it once, adds it, opens its sign-in in the browser |

`computerIsReady`: every part and at least one agent are `Ready`. There is no `docker` line when the
connected forge is the user's own.

```mermaid
stateDiagram-v2
  direction LR
  Missing --> InProgress: install
  Stopped --> InProgress: install, or on its own while a tab watches
  InProgress --> Ready
  InProgress --> Failed
  InProgress --> Missing: stopInstall
  Failed --> InProgress: install
  Ready --> Stopped: Docker quits
  Ready --> SignedOut: the agent lost its login
  Ready --> InProgress: signIn
  SignedOut --> InProgress: install or signIn
```

`Missing` has `canInstall`, and `Stopped` has `canStart`. Both are false when only the user can do it:
on Linux, git and Docker need admin rights, which Agent OS never asks for.

## A stopped Docker or forge starts again on its own

Docker or the managed forge can stop while the GUI is open. While a tab watches, each look
(every 10 seconds) also starts what stopped (`startForgeIfItStopped`): Docker first, when it is
installed and stopped, then the managed forge. The user presses nothing.

- It needs a connected managed forge. It never installs Docker, and never connects another forge.
- Docker Desktop opens behind the other windows. macOS ignores an `open` of an app that is still
  closing, so Agent OS opens it again every 30 seconds until the engine answers.
- After a failure, the line is `Failed` with the reason, and the next try comes after 1 minute.
- "Stop the install" also stops this. It starts again after the next install, or after the forge was
  ready again.
- Agent OS cannot start Docker Engine on Linux (admin rights), another engine such as OrbStack, or the
  user's own Gitea. It sees when they answer again, and then the forge starts.

## The RPCs

- `computerSetup.watch` streams the setup now, then each change. While a tab watches, the daemon looks
  at the computer again every 10 seconds, so it also sees a Docker that quits.
- `computerSetup.install` (`SetupChoices`: `forge`, `agents`) answers at once. git, each agent, and
  Docker then the managed forge install at the same time in the daemon. A failure stops only its own
  line (a failed Docker also ends the wait of the forge). A line that installs already goes on.
- With no `forge` in the choices, the connected forge stays, and a managed one starts again. With the
  user's own forge, Docker is not installed.
- `computerSetup.signIn` (`agent`) opens the agent's sign-in page and answers when the user is signed in.
  A second call opens the page again; the first one then fails. A closed tab does not stop it.
- `computerSetup.stopInstall` stops all installs. Finished lines stay.

Nothing is stored: the state comes from the computer, and the progress is in daemon memory.

## The sign-in of an agent

An agent with no login refuses each message, so it is not `Ready`. The daemon asks it with
`AgentRuntime.signInState` (ACP `auth/status`; no prompt, so no cost). It trusts a login for 5
minutes; it asks an agent with no login at each look, so a login from a terminal also counts. An
agent that has no `auth/status` counts as signed in. An agent that does not start is `Failed`.

`computerSetup.install` with that agent starts the agent's own sign-in (`AgentRuntime.signIn`, the
method `signIn.acpMethodId` of the preset). It opens the agent's page in the browser, and the line
shows `WaitingForUser` with `SignInInTheBrowser` for up to 10 minutes. The login goes from the
browser to the agent; Agent OS never sees it. `SignedOut` with `canSignIn: false` is an agent with no
preset: the user signs in with its own program.

The requirement chat calls `computerSetup.signIn`. The agent refused a message, and that counts more than
its `auth/status`: this call opens the page also when the agent says `SignedIn` or `CannotTell`.

## Docker Desktop on macOS

`DockerDesktopLive` does the steps of
[Docker's guide](https://docs.docker.com/desktop/setup/install/mac-install/):

1. Download `Docker.dmg` from `desktop.docker.com` to `~/.agent-os/docker-download` (deleted at the end).
2. Copy the app to Applications as `Docker.app.agent-os-unfinished`.
3. Check that Docker Inc signed the copy (`codesign`, team `9BNSXJN65R`). If not, delete it.
4. Rename it to `Docker.app`. A `Docker.app` that is there already is never replaced.
5. Open it, and wait until `docker version` gets an answer from the engine.

Docker Desktop asks the user to accept its terms at its first start. Agent OS never accepts them for
the user: the line shows `WaitingForUser` with `AcceptTheDockerTerms`.

A daemon that started before the install does not have Docker's folders on its PATH, so
`searchPathWithDockerDesktop` adds them for the tool check, the agents and the forge container.

## git on macOS

A Mac has a `/usr/bin/git` file from the start, but it works only with Apple's command line tools. So
`ToolProbe` asks `xcode-select -p` before it runs that file. `GitInstallerLive` runs
`xcode-select --install`, the user finishes Apple's window (`FinishTheGitInstaller`), and Agent OS
waits until git runs.
