# Recovery and upgrade (slice 9)

Status: plan. Scope: one user, one device. No new service.

## Goal

After a crash, a restart or a new binary, work continues with no hand steps. The user can also
remove Agent OS from the computer.

## What is built already

| Case                                      | What happens today                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Crash inside `applyChange`                | Rolled back (one transaction)                                                                        |
| Stale pid file or socket after a crash    | `Lifecycle.acquire` removes them                                                                     |
| A migration is needed                     | The file is copied to `agent-os.sqlite.before-<n>`, then migrated                                    |
| PR steps cut by a crash                   | `PullRequestSync` finds the PR by branch at the next round                                           |
| A work tree left by a crash               | `TaskWorktrees.prepare` removes it before the next attempt                                           |
| Claims and work trees of a crashed daemon | Released and removed at the next start (G1, G2): [execution.md](../execution.md#start-after-a-crash) |

## Gaps and the fix for each

| #   | Gap                                                                                                                      | Fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| G3  | An older binary opens a database that a newer binary migrated. The migrator does nothing, and old code reads new tables. | Refuse to start: `DatabaseNewerThanDaemon { database, daemon }`. The message says: install the newer binary, or copy `agent-os.sqlite.before-<n>` back.                                                                                                                                                                                                                                                                                                                                                      |
| G4  | After the user puts in a new binary, the old daemon keeps running. The CLI and daemon can have different RPCs.           | The CLI reads `status.version` first. If it is not the CLI's version, the CLI restarts the daemon itself (stop, then start) and says so. Running attempts are released, as on any stop. New command `daemon restart` does the same by hand.                                                                                                                                                                                                                                                                  |
| G5  | No `agent-os upgrade`.                                                                                                   | Wait for a release pipeline (there are no releases now, version `0.0.0`). Today: build the new binary, then `agent-os daemon restart`. The handbook says this.                                                                                                                                                                                                                                                                                                                                               |
| G6  | No `agent-os uninstall`.                                                                                                 | Stop the daemon; remove the secrets from the OS keychain; remove the `agent-os` git remote and `git worktree prune` in each project clone (task branches stay: they are the user's code); remove `~/.agent-os` (only with the marker file) but keep `~/.agent-os/forge/`, which holds the forge data (code and PRs). `--remove-forge` also removes the forge container and `forge/`, and the confirmation says that code and PRs in the forge are then lost. The user types the word `uninstall` to confirm. |

## Not in this slice

- The seeded simulation of all 9 invariants. It is too large for the gain now. Each gap gets its own
  test that stops the daemon at the crash point.
- Self-update from GitHub Releases (G5). It needs a release pipeline first.

## Decision: keep claims for now

Cut 1 of the complexity review (remove claims, leases and heartbeats) fits here, because G1 makes
the lease almost unused on one device. Slice 9 adds G1 and keeps claims. Cut 1 comes later in its own
PR. Reason: a small slice is easy to review, and the discard flow and `git-credential` also change
with cut 1. The other way was to remove claims in this slice: less code at the end, but a larger PR.

## PRs

One PR for each gap, each with its interface, its live code, its tests and its docs. Each gap is
small, so an interface-only PR would need placeholder Layers that nobody uses.

1. Start-up recovery (G1, G2). Built: see [execution.md](../execution.md#start-after-a-crash).
2. Newer database guard (G3).
3. Version check, restart on a new version, and `daemon restart` (G4, G5 docs).
4. `agent-os uninstall` (G6).
