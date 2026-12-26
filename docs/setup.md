# Computer setup

What a computer needs before the first project, and how Agent OS installs it after one yes. Code:
`packages/daemon/src/setup`, `packages/domain/src/ComputerSetup.ts`. The home folder comes first and
is not part of this page: see [overview.md](overview.md).

## Parts and agents

| Line           | `Ready` when                                                         | `Install` does                                |
| -------------- | -------------------------------------------------------------------- | --------------------------------------------- |
| `git`          | `git --version` works                                                | macOS: opens Apple's installer                |
| `docker`       | A Docker engine answers (Docker Desktop, OrbStack, Colima)           | macOS: installs Docker Desktop, or starts it  |
| `forge`        | A forge is connected and accepts the token                           | Starts and connects the managed Gitea         |
| each **agent** | It is added (`agents` table). `claude` and `codex` are always listed | Installs its adapter, starts it once, adds it |

`computerIsReady`: every part and at least one agent are `Ready`. There is no `docker` line when the
connected forge is the user's own.

```mermaid
stateDiagram-v2
  direction LR
  Missing --> InProgress: install
  Stopped --> InProgress: install
  InProgress --> Ready
  InProgress --> Failed
  InProgress --> Missing: stopInstall
  Failed --> InProgress: install
  Ready --> Stopped: Docker quits
```

`Missing` has `canInstall`, and `Stopped` has `canStart`. Both are false when only the user can do it:
on Linux, git and Docker need admin rights, which Agent OS never asks for.

## The RPCs

- `computerSetup.watch` streams the setup now, then each change. While a tab watches, the daemon looks
  at the computer again every 10 seconds, so it also sees a Docker that quits.
- `computerSetup.install` (`SetupChoices`: `forge`, `agents`) answers at once. git, each agent, and
  Docker then the managed forge install at the same time in the daemon. A failure stops only its own
  line (a failed Docker also ends the wait of the forge). A line that installs already goes on.
- With no `forge` in the choices, the connected forge stays, and a managed one starts again. With the
  user's own forge, Docker is not installed.
- `computerSetup.stopInstall` stops all installs. Finished lines stay.

Nothing is stored: the state comes from the computer, and the progress is in daemon memory.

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
