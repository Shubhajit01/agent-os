# Change, recovery and upgrade (slices 8 and 9)

## Change a requirement (slice 8)

A locked requirement never changes. A change is a new requirement (`req add`). `ChangeManager` then
cleans up the old requirement's unfinished tasks and adjusts the task DAG. It applies `task.discarded`
for each task of the replaced subtree, in one transaction, before the new plan. The `ChangeManager`
interface exists. No live Layer exists.

Contracts are the identity across a re-plan, so V1 (one provider per contract) holds.
Tasks of the replaced requirement are not in `T` when the new plan is made.

## Start-up recovery (slice 9)

```mermaid
sequenceDiagram
  participant M as DaemonMain
  participant S as ProjectStateStore
  participant RC as Reconciler
  M->>S: open ~/.agent-os/agent-os.sqlite
  alt migration needed
    S->>S: copy file to agent-os.sqlite.before-<version>, migrate
  end
  M->>S: expireStale -> task.released
  M->>RC: reconcile: open PRs for verified tasks, see merges
  M->>M: Scheduler.start
```

Opening and migrating the database is built. The rest comes with execution and the Reconciler.

On `daemon stop`, the daemon also stops the `Scheduler` and applies `task.released` for running tasks.

## Crash windows

| Crash happens                                 | State left behind       | Recovery                                                         |
| --------------------------------------------- | ----------------------- | ---------------------------------------------------------------- |
| Inside `ProjectStateStore.apply`              | Nothing (rolled back)   | None needed (built)                                              |
| After `task.claimed`, before the agent starts | Claim, no work          | The lease expires: `task.released`                               |
| While the agent runs                          | Branch, partial commits | The lease expires; the next attempt continues on the same branch |
| Failed migration                              | Old file copied         | Copy `agent-os.sqlite.before-<version>` back by hand (built)     |
| Disk lost                                     | Nothing                 | Code and PRs are in Gitea; tasks are lost (Phase 2 fixes this)   |

The crash windows around PRs are in [review-and-merge.md](review-and-merge.md).

## Seeded simulation

A seeded simulation of all 9 invariants ([overview.md](../overview.md)) with a `TestClock` and fake
ports checks the whole system through crashes.

## Upgrade and remove

`agent-os upgrade` and `agent-os uninstall` are not built.
