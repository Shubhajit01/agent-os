# Recovery and upgrade (slice 9)

Status: plan, for owner review. Scope: one user, one device. No new service.

## Goal

After a crash, a restart or a new binary, work continues with no hand steps. The user can also
remove Agent OS from the computer.

## What is built already

| Case                                   | What happens today                                                |
| -------------------------------------- | ----------------------------------------------------------------- |
| Crash inside `applyChange`             | Rolled back (one transaction)                                     |
| Stale pid file or socket after a crash | `Lifecycle.acquire` removes them                                  |
| A migration is needed                  | The file is copied to `agent-os.sqlite.before-<n>`, then migrated |
| PR steps cut by a crash                | `PullRequestSync` finds the PR by branch at the next round        |
| A work tree left by a crash            | `TaskWorktrees.prepare` removes it before the next attempt        |
| A task claim of a dead daemon          | Released when its lease ends (5 minutes) at a round               |

## Gaps and the fix for each

| #   | Gap                                                                                                                      | Fix                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | After a crash, `claimed` and `running` tasks wait up to 5 minutes for the lease to end.                                  | At start, before the project run machines start, release every `claimed` and `running` task (`task.released`). Only one daemon runs per home (process lock), so no other holder exists.                                                                          |
| G2  | Work tree folders of tasks that are `done`, `failed` or `discarded` can stay in `~/.agent-os/work` after a crash.        | At start, remove each work tree folder whose task does not run, then `git worktree prune` in each project clone. Branches stay.                                                                                                                                  |
| G3  | An older binary opens a database that a newer binary migrated. The migrator does nothing, and old code reads new tables. | Refuse to start: `DatabaseNewerThanDaemon { database, daemon }`. The message says: install the newer binary, or copy `agent-os.sqlite.before-<n>` back.                                                                                                          |
| G4  | After the user puts in a new binary, the old daemon keeps running. The CLI and daemon can have different RPCs.           | The CLI reads `status.version` first. If it is not the CLI's version, it stops and says `agent-os daemon restart`. New command `daemon restart` = stop, then start.                                                                                              |
| G5  | No `agent-os upgrade`.                                                                                                   | Wait for a release pipeline (there are no releases now, version `0.0.0`). Today: build the new binary, then `agent-os daemon restart`. The handbook says this.                                                                                                   |
| G6  | No `agent-os uninstall`.                                                                                                 | Stop the daemon; remove the secrets from the OS keychain; remove each `<repo>/.agent-os` link; remove `~/.agent-os` (only with the marker file). The forge container and its data stay, unless `--remove-forge`. The user types the word `uninstall` to confirm. |

### Start-up order (G1, G2)

```mermaid
sequenceDiagram
  participant M as DaemonMain
  participant S as ProjectStateStore
  participant W as TaskWorktrees
  participant SC as Scheduler
  M->>S: open and migrate (built); refuse a newer database (G3)
  M->>S: releaseTasksOfStoppedDaemon -> task.released for each claimed or running task
  M->>W: removeWorktreesOfStoppedTasks
  M->>SC: start (first round syncs PRs, built)
```

## Not in this slice

- The seeded simulation of all 9 invariants. It is too large for the gain now. Each gap gets its own
  test that stops the daemon at the crash point.
- Self-update from GitHub Releases (G5). It needs a release pipeline first.

## Choice for the owner

Cut 1 of the complexity review (remove claims, leases and heartbeats) fits here, because G1 makes
the lease almost unused on one device. Two ways:

- **A (recommended):** slice 9 adds G1 and keeps claims. Cut 1 is its own PR later. Small, safe.
- **B:** slice 9 also removes claims, leases, heartbeats and status `claimed`. Less code at the end,
  but a larger slice: the discard flow and `git-credential` must then ask "is the task running".

## PRs

1. Interfaces and docs: `DatabaseNewerThanDaemon`, `ProjectStateStore.releaseTasksOfStoppedDaemon`,
   `TaskWorktrees.removeWorktreesOfStoppedTasks`, `daemon.restart` in the CLI, `uninstall`
   command shape. Handbook and KB pages.
2. Start-up recovery (G1, G2) in `DaemonMain`, with crash tests.
3. Newer database guard (G3).
4. Version check and `daemon restart` (G4, G5 docs).
5. `agent-os uninstall` (G6).
