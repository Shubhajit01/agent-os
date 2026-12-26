# Guided setup

Setup works like the install wizard of a desktop app. The user sees at the start what this computer
needs, says yes once, and Agent OS installs it. The user adds a project only when all parts are ready.

## What the user sees

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Welcome: agent-os open
  Welcome --> Choose: Create the folder
  Choose --> Installing: Install
  Installing --> Choose: Stop
  Installing --> Failed: a part failed
  Failed --> Installing: Try again
  Installing --> Finished: all parts are ready
  Finished --> AddProject: Add a project
```

1. **Welcome.** The home folder and the yes to make it.
2. **Choose.** One list: git, Docker Desktop, the forge, the coding agents. Each row says if it is
   ready, or what Agent OS will install. The user picks the agents, the forge (managed Gitea is
   chosen already) and desktop alerts. "Install" is the yes for all of it.
3. **Installing.** The same list. Each row shows a spinner, what it does now, and the downloaded part
   of a download. When the user must act in another window (Docker's terms, Apple's installer), the
   row says so.
4. **Finished.** "Add a project".

A computer that is not ready and has no project opens on the wizard. In every other place, the
"Add a project" button becomes "Finish setup" while a part is not ready. That is also so when a part
stops later, such as Docker after a reboot.

## Decisions

- **Agent OS installs Docker Desktop on macOS.** The owner asked for it (2026-12-26). This replaces
  the decision to show only a link. Docker's guide installs with a copy to Applications, and since
  version 4.89 Docker Desktop asks for no password at its first start.
- **Agent OS never accepts Docker's terms for the user.** Docker Desktop shows them at its first start.
- **Linux keeps the instructions** for git and Docker: both need admin rights, which Agent OS does not ask for.
- **The install runs in the daemon**, not in the tab, so that a reload does not stop a long download.
- **One agent is enough.** Each agent has its own state. A second one that fails does not hold the user
  back from a project.
- **A connected forge stays.** `computerSetup.install` with no forge keeps it, so nobody types the token
  of their own Gitea again.
- **Settings uses the same install** to add an agent, so it shows the same progress.
- **No new table.** The state comes from the computer. The progress is in memory.

## Parts to build

| Part                                                          | Where                         |
| ------------------------------------------------------------- | ----------------------------- |
| `ComputerSetup` (parts and their states), `ComputerSetupRpcs` | `packages/domain`, `protocol` |
| `GitInstaller`, `DockerDesktop`, `SetupInstaller`             | `packages/daemon/src/setup`   |
| The wizard, and the gate before "Add a project"               | `apps/gui/src/features/setup` |
