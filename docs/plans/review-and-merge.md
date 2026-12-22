# Review and merge (slice 7)

Each task of 6b ends at a pushed branch `agent-os/<task>` with status `verified`. Nothing opens a
PR, and nothing sees a merge. A dependent task starts only when its provider is `done` (D3 in
[execution.md](../execution.md)), so today only the tasks with no dependency run.

The `Reconciler` closes this gap. It keeps the forge and the Core state in step:

1. It opens a PR for each `verified` task.
2. It checks each open PR against M1 to M6 ("mergeable with no issues").
3. It merges a mergeable PR, or it sends the task back to the agent with the reason.
4. It sees a merge (by the Reconciler or by a person) and applies `task.done`. Then the dependent
   tasks become ready, and the scheduler starts them.

The `Reconciler` interface exists (`execution/Reconciler.ts`), and `ForgeApi` has the PR calls
(`GiteaForgeApiLive`, and `forgeApiFake` for tests). No `Reconciler` live Layer exists.

## What the user gets

| Command                                 | RPC               | What happens                                                         |
| --------------------------------------- | ----------------- | -------------------------------------------------------------------- |
| none                                    |                   | PRs open, merge, and dependents start on their own                   |
| `agent-os tasks`                        | `task.list`       | Adds the PR link and, for `in_review`, the M checks that do not pass |
| `agent-os settings set review.merge …`  | `settings.set`    | `auto` (default) or `manual` (a person merges in the forge)          |
| `agent-os scheduler pause`              | `scheduler.pause` | Also stops the review machine: no PR opens, no merge                 |
| Forge web UI: "Request changes" on a PR |                   | M5 fails: the task goes back to the agent with the review comments   |

## Decisions (proposed, for the owner)

| #   | Question                             | Recommendation                                                                                                                                                                           |
| --- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Who merges?                          | The Reconciler, when M1 to M6 pass. Setting `review.merge`: `auto` (default) or `manual`. Reason: the user only gives requirements, and D3 makes each dependent wait for a merge.        |
| R2  | Which checks make "mergeable"?       | All of M1 to M6 (below). M2 and M3 are confirmed. M1, M4, M5, M6 are proposed.                                                                                                           |
| R3  | M3 when the forge has no CI          | No required check on the base branch counts as green. Required checks = the status contexts of the base branch protection. A pending check waits; a failed one sends the task back.      |
| R4  | How to merge                         | Squash, with the PR title as the commit subject. Delete the branch on the forge after the merge.                                                                                         |
| R5  | The base branch moved                | No conflict: the Reconciler asks the forge to update the PR branch (rebase), then waits for M3 on the new head. Conflict: the task goes back to the agent (R6).                          |
| R6  | How a task goes back to the agent    | New change `task.rework.needed {task, reason, details}`: status `in_review` to `planned`, the PR and branch stay. The next attempt resumes the branch and gets the reason in the prompt. |
| R7  | How many rework rounds               | 3, its own count (not the attempt count). The 4th need fails the task (`task.failed`).                                                                                                   |
| R8  | A person closes the PR with no merge | `task.failed` with the note "PR closed with no merge". The requirement then fails (rule of slice 5).                                                                                     |
| R9  | PR title and body                    | `RunOutcome` gets `pullRequestTitle` (Conventional Commits, checked like the commits). Body: the summary and the criteria with evidence. `task.verified` stores both (migration 7).      |
| R10 | Where the Reconciler runs            | A child machine of the project run machine: the review machine. One parent per project still holds all. After `task.done` the child sends `Wake` to the parent.                          |
| R11 | When it runs                         | At start-up, on `task.verified`, and every `review.pollSeconds` (default 30, minimum 5). Forge webhooks come later (Phase 2).                                                            |
| R12 | Forge errors                         | A retryable `ForgeApiError`: the review machine waits and tries again (no pause). An access error (sign-in, token): the project pauses with the reason, as D7.                           |
| R13 | Proof of a merge                     | The forge's `merged` and `merge_commit_sha` only. No `Git.isAncestor` (the forge is the source of truth for code; one less call).                                                        |
| R14 | Clean up after `done`                | `Workspaces.remove` deletes the worktree and the local branch. Today no code removes a worktree.                                                                                         |

Specific questions:

- R1: is `auto` the right default, or do you want to merge by hand at the start (`manual`)?
- R3: in your projects, does the forge have CI (Gitea Actions)? If not, M3 passes with no checks.
- R4: squash, or a merge commit (keeps the agent's commits on `main`)?
- R6: is one change with a `reason` (`conflict`, `checks-failed`, `changes-requested`) good, or
  do you want one change for each reason?
- R8: failed, or discarded (no failure of the requirement)?
- R10: one parent per project with two kinds of children (attempt, review), or a separate machine
  per project for review?

## Mergeable: M1 to M6

| #   | Check                                                                  | Source                | On failure                                    |
| --- | ---------------------------------------------------------------------- | --------------------- | --------------------------------------------- |
| M1  | The PR is open, and its head is the latest commit of `agent-os/<task>` | forge PR, branch      | Closed: R8. Old head: wait (push in progress) |
| M2  | No merge conflict with the base branch (Gitea `mergeable: true`)       | forge PR              | Rebase on the forge, or rework (R5)           |
| M3  | All required checks on the head commit are `success`                   | forge combined status | Pending: wait. Failed: rework `checks-failed` |
| M4  | The task status is `in_review` (the agent's own criteria passed)       | Store                 | Wait                                          |
| M5  | No review asks for changes (the last review of each reviewer)          | forge reviews         | Rework `changes-requested` with the comments  |
| M6  | No open discussion names the task (`discussion.opened` `blocks`)       | Store                 | Wait for the answer                           |

A human approval is not a check. With `review.merge: manual`, a person merges instead.

`mergeProblems(facts)` is a pure function in `domain` (fast-check tests). It gives the list of the
checks that fail. `nextReviewStep(problems, mergeMode)` picks one `ReviewStep`, the first that
applies: `FailTask` (closed), `SendTaskBackToAgent` (conflict, failed check, changes asked),
`UpdatePullRequestBranch` (behind), `WaitForChange` (old head, pending check, open discussion,
`manual`), else `MergePullRequest`. The Reconciler only reads the facts and acts.

## Review machine

```mermaid
stateDiagram-v2
  direction LR
  [*] --> CheckingPullRequests
  CheckingPullRequests --> WaitingForForgeChanges: PullRequestsChecked
  CheckingPullRequests --> CheckingPullRequests: CheckPullRequestsNow
  WaitingForForgeChanges --> CheckingPullRequests: CheckPullRequestsNow, NextCheckIsDue
  CheckingPullRequests --> ForgeUnreachable: ForgeFailed
  ForgeUnreachable --> CheckingPullRequests: CheckPullRequestsNow, NextCheckIsDue
  CheckingPullRequests --> Paused: Pause, ForgeAccessLost
  WaitingForForgeChanges --> Paused: Pause
  ForgeUnreachable --> Paused: Pause
  Paused --> CheckingPullRequests: Resume
```

In `CheckingPullRequests` it runs `reconcile(project)`: for each task, one step by status. The
parent starts the review machine as a child when it starts. The parent sends it
`CheckPullRequestsNow` when an attempt ends, and `Pause` and `Resume` with its own. The child tells
the parent `Wake` when tasks changed (done, sent back, failed) and `DeviceProblem` when the forge
access is lost. Code: `execution/live/ReviewMachine.ts`, `ReconcilerLive.ts`.

```mermaid
flowchart TD
  V[verified] --> F{findPullRequestByBranch}
  F -- none --> O[openPullRequest] --> L[apply pr.linked]
  F -- found --> L
  R[in_review] --> G[getPullRequest + checks + reviews]
  G --> C{state}
  C -- merged --> D[apply task.done merged] --> W[remove worktree, Wake parent]
  C -- closed --> X[apply task.failed]
  C -- open --> M{mergeProblems}
  M -- none, auto, not paused --> MG[mergePullRequest squash] --> D
  M -- behind, no conflict --> UP[updatePullRequestBranch rebase]
  M -- conflict, checks failed, changes requested --> RW[apply task.rework.needed]
  M -- pending, discussion, manual --> WAIT[nothing now]
```

## Open a PR (no outbox)

```mermaid
sequenceDiagram
  participant RV as Review machine
  participant S as ProjectStateStore
  participant F as ForgeApi
  RV->>S: tasks with status verified
  RV->>F: findPullRequestByBranch(agent-os/<task>)
  alt none
    RV->>F: openPullRequest {head, base, title, body}
  end
  RV->>S: apply(pr.linked {task, pr, url})
```

It looks for a PR on the branch before it opens one, so a crash between the two steps opens no
second PR (invariant 9).

## Merge and see a merge

```mermaid
sequenceDiagram
  actor U as User (manual mode)
  participant F as ForgeApi
  participant RV as Review machine
  participant S as ProjectStateStore
  participant P as Project run machine
  RV->>S: tasks with status in_review
  RV->>F: getPullRequest, headStatus, reviews
  RV->>RV: mergeProblems(facts)
  alt no problem and review.merge = auto
    RV->>F: mergePullRequest(squash, delete branch)
  else manual
    U->>F: merge in the web UI
  end
  RV->>F: getPullRequest (next check)
  F-->>RV: merged, mergeCommit
  RV->>S: apply(task.done merged, commit)
  RV->>P: Wake
  Note over P: dependents are ready (R2) and start
```

## Send back to the agent

The next attempt reads the reason and the details from the task's last `task.rework.needed` in
the history (`lastReworkRequest`). The prompt says the round, the reason and what to fix; for a
conflict, the agent merges the base branch with the message `chore: merge <base>`.

```mermaid
sequenceDiagram
  participant RV as Review machine
  participant S as ProjectStateStore
  participant P as Project run machine
  participant R as TaskRunner
  RV->>S: apply(task.rework.needed {task, reason, details})
  Note over S: in_review to planned; PR, branch, rework count kept
  RV->>P: Wake
  P->>R: run (resumes agent-os/<task>)
  Note over R: the prompt has the reason and details (conflict files, failed checks, review comments)
  R->>S: task.verified (the PR is found by branch: pr.linked again)
```

## Interfaces

| Where               | What                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `domain` `Changes`  | `task.verified` gets `pullRequest {title, body}`; new `task.rework.needed {task, reason, details}`                              |
| `domain` `Run`      | `RunOutcome.pullRequestTitle`; `ReworkReason` (`conflict`, `checks-failed`, `changes-requested`)                                |
| `domain` `Review`   | `PullRequestFacts`, `MergeProblem` (M1 to M6), `mergeProblems`, `ReviewStep`, `nextReviewStep`                                  |
| `domain` `Settings` | `review.merge` (`auto`, `manual`), `review.pollSeconds` (minimum 5)                                                             |
| `ForgeApi`          | `findPullRequestByBranch`, `openPullRequest`, `readPullRequestFacts`, `squashMergePullRequest`, `rebasePullRequestBranchOnBase` |
| `ProjectStateStore` | migration 7: `pull_request_text`, `rework_rounds`; the new change                                                               |
| `Reconciler`        | `reconcile(project)` gives `ReconcileReport` (adds `mergedPullRequests`, `tasksSentBack`)                                       |
| `TaskRunner`        | the rework reason and details in the prompt of the next attempt                                                                 |

Gitea operations in `gitea-client` (`scripts/generate.ts`): `repoGetPullRequestByBaseHead`,
`repoCreatePullRequest`, `repoGetPullRequest`, `repoGetCombinedStatusByRef`, `repoListPullReviews`,
`repoGetPullReviewComments`, `repoMergePullRequest`, `repoUpdatePullRequest` (style rebase), and
`repoGetBranch` (branch head, and the required check patterns of the base branch's protection).

## PR split

| #   | PR                                                                                                                    | Depends on |
| --- | --------------------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | Interfaces: domain schemas (`Review.ts`), the changes, settings keys, `Reconciler`; Store migration 7; PR title check | plan       |
| 2   | `mergeProblems`, `nextReviewStep` in `domain` with fast-check tests                                                   | 1          |
| 3   | Gitea: generate the operations, `ForgeApi` PR methods in `GiteaForgeApiLive` and `forgeApiFake`                       | 1          |
| 4   | `TaskRunner`: the rework reason and details in the prompt                                                             | 1          |
| 5   | `ReconcilerLive`, the review machine (child of the project run machine), daemon wiring                                | 2, 3       |
| 6   | `tasks` and `scheduler status` show the PR and the review state                                                       | 4, 5       |
| 7   | Docs: move this plan into a KB page and delete the plan                                                               | 6          |

The Store must apply each change of the `Change` union, so the Store part goes with the
interfaces (as in slice 6b). The `ForgeApi` methods come with their Gitea calls (PR 3): a live
Layer has no stubs.

PRs 2 to 4 can go in parallel.

## Crash windows

| Crash happens                             | State left behind      | Recovery                                                      |
| ----------------------------------------- | ---------------------- | ------------------------------------------------------------- |
| After `task.verified`, before the PR      | Verified, no PR        | No PR on the branch, so the Reconciler opens one              |
| After the PR, before `pr.linked`          | PR exists, not linked  | The Reconciler finds the PR by branch and applies `pr.linked` |
| After the merge, before `task.done`       | Merged PR, `in_review` | The next check sees `merged` and applies `task.done`          |
| A person merges while the daemon is off   | Merged PR              | The Reconciler at start-up applies `task.done`                |
| After the rebase call, before CI finishes | New head, M3 pending   | M3 waits for the checks of the new head                       |
| Forge down                                | Verified tasks wait    | Agents keep running; the review machine tries again later     |

## Later in this area

- Forge webhooks in place of the poll (Phase 2).
- Stacked branches: start a dependent when its provider is mergeable, not merged.
- A GitHub `ForgeApi` adapter.
