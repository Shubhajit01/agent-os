# Review and merge (slice 7)

The `Reconciler` keeps the forge and the Core state in step. It opens a PR for each verified task,
and it sees when a person merges. The `Reconciler` interface exists. No live Layer exists, and
`ForgeApi` has no PR calls yet.

It runs at start-up, after each change, and on a timer.

## Open a PR (no outbox)

```mermaid
sequenceDiagram
  participant RC as Reconciler
  participant S as ProjectStateStore
  participant F as ForgeApi
  RC->>S: tasks with status verified
  RC->>F: findPullRequestByBranch(agent-os/<task>)
  alt none
    RC->>F: openPullRequest
  end
  RC->>S: apply(pr.linked {number, url})
```

The Reconciler looks for a PR on the task branch before it opens one, so a crash between the two
steps opens no second PR.

## See a merge

```mermaid
sequenceDiagram
  actor U as User
  participant F as Forge web UI
  participant RC as Reconciler
  participant G as Git
  participant S as ProjectStateStore
  U->>F: review the PR, merge it
  RC->>S: tasks with status in_review
  RC->>F: getPullRequest(pr_number)
  F-->>RC: merged, mergeCommit
  RC->>G: fetch, isAncestor(mergeCommit, default branch)
  RC->>S: apply(task.done merged, commit)
  Note over S: tasks that depend on it become ready
```

`req show` then shows the new progress. The requirement is `done` when all its tasks are done.

## What it adds

- `ForgeApi`: `findPullRequestByBranch`, `openPullRequest`, `getPullRequest`.
- `Git`: `fetch`, `isAncestor`.
- The mergeable checks M1 to M6 ([task-execution.md](task-execution.md)).

## Crash windows

| Crash happens                           | State left behind     | Recovery                                                      |
| --------------------------------------- | --------------------- | ------------------------------------------------------------- |
| After `task.verified`, before the PR    | Verified, no PR       | No PR on the branch, so the Reconciler opens one              |
| After the PR, before `pr.linked`        | PR exists, not linked | The Reconciler finds the PR by branch and applies `pr.linked` |
| A person merges while the daemon is off | Merged PR             | The Reconciler at start-up applies `task.done`                |
| Forge down                              | Verified tasks wait   | Agents keep running; the Reconciler opens PRs later           |
