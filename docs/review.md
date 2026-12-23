# Review and merge

Each task ends at a pushed branch `agent-os/<task>` with status `verified` ([execution.md](execution.md)).
The `PullRequestSync` keeps the forge and the Core state in step:

1. It opens a PR for each `verified` task.
2. It checks each open PR against M1 to M6 ("mergeable with no issues").
3. It merges a mergeable PR, or it sends the task back to the agent with the reason.
4. It sees a merge (its own or a person's) and applies `task.done`. Then the dependent tasks
   become ready, and the scheduler starts them.
5. It closes the open PR of a discarded task ([requirements.md](requirements.md), "Change a
   requirement").

Code: `execution/PullRequestSync.ts`, `execution/live/PullRequestSyncLive.ts`, `execution/live/ReviewMachine.ts`,
`domain/Review.ts`, `domain/MergeProblems.ts`, and the PR calls of `ForgeApi`.

## What the user does

| Command                                 | RPC                | What happens                                                           |
| --------------------------------------- | ------------------ | ---------------------------------------------------------------------- |
| none                                    |                    | PRs open, merge, and dependents start on their own                     |
| `agent-os tasks`                        | `task.list`        | Each task with its PR number and link, and how many times it went back |
| `agent-os scheduler status`             | `scheduler.status` | Also the state of the review machine (`review`)                        |
| `agent-os settings set review.merge …`  | `settings.set`     | `auto` (default) or `manual` (a person merges in the forge)            |
| `agent-os scheduler pause`              | `scheduler.pause`  | Also pauses the review machine: no PR opens, no merge                  |
| Forge web UI: "Request changes" on a PR |                    | M5 fails: the task goes back to the agent with the review comments     |

## Rules

| #   | Topic                            | Rule                                                                                                                                                                                        |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Who merges                       | The `PullRequestSync`, when M1 to M6 pass and `review.merge` is `auto`. With `manual`, a person merges in the forge and the `PullRequestSync` sees the merge.                               |
| R3  | M3 with no CI                    | Required checks are the status contexts of the base branch protection. No required check: M3 passes. A pending check waits; a failed one sends the task back.                               |
| R4  | How it merges                    | Squash, with the PR title as the commit subject, at the head that was checked (`expectedHead`). The forge deletes the branch after the merge.                                               |
| R5  | The base branch moved            | No conflict: the forge rebases the PR branch on the base (`rebasePullRequestBranchOnBase`), and M3 waits for the checks of the new head. Conflict: the task goes back to the agent.         |
| R6  | Back to the agent                | The change `task.rework.needed {task, reason, details}`: `in_review` to `planned`; the PR and branch stay. The next attempt resumes the branch and has the reason in its prompt.            |
| R7  | Rework rounds                    | `MAX_REWORK_ROUNDS` is 3, counted in `rework_rounds` (not the attempt count). The next need fails the task.                                                                                 |
| R8  | A person closes the PR           | `task.failed` with the note "PR closed with no merge". The requirement then fails.                                                                                                          |
| R9  | PR title and body                | The agent gives `pullRequestTitle` in `RunOutcome` (Conventional Commits, checked by the runner). `task.verified` stores the title and the body (summary and criteria with evidence).       |
| R10 | Where the `PullRequestSync` runs | In the review machine, a child of the project run machine.                                                                                                                                  |
| R11 | When it runs                     | When the review machine starts, when an attempt ends, and every `review.pollSeconds` (default 30, minimum 5).                                                                               |
| R12 | Forge errors                     | A `ForgeApiError`: the review machine waits `review.pollSeconds` and tries again. No forge connection or token: the project pauses with the reason.                                         |
| R13 | Proof of a merge                 | The forge's `merged` state and merge commit only.                                                                                                                                           |
| R14 | Clean up after `done`            | After `task.done`, `TaskWorktrees.deleteTaskBranch` deletes the local branch `agent-os/<task>` and its remote-tracking ref. An error is only logged. The work tree goes after each attempt. |

A project whose code is not pushed to the forge yet (`forge.pushedAt` not set) has nothing to
syncPullRequests.

## Mergeable: M1 to M6

| #   | Check                                                                  | Source                | On failure                                    |
| --- | ---------------------------------------------------------------------- | --------------------- | --------------------------------------------- |
| M1  | The PR is open, and its head is the latest commit of `agent-os/<task>` | forge PR, branch      | Closed: R8. Old head: wait (push in progress) |
| M2  | No merge conflict with the base branch                                 | forge PR              | Behind: rebase on the forge. Conflict: rework |
| M3  | All required checks on the head commit are `success`                   | forge combined status | Pending: wait. Failed: rework `checks-failed` |
| M4  | The task status is `in_review` (the agent's own criteria passed)       | Store                 | Only `in_review` tasks are checked            |
| M5  | No review asks for changes (the last review of each reviewer)          | forge reviews         | Rework `changes-requested` with the comments  |
| M6  | No open discussion blocks the task (`discussion.opened` `blocks`)      | Store                 | Wait for the answer                           |

A human approval is not a check. With `review.merge: manual`, a person merges instead.

`mergeProblems(facts)` gives the list of the checks that fail (fast-check tests). Then
`nextReviewStep(problems, mergeMode)` picks one `ReviewStep`, the first that applies:
`FailTask` (closed), `SendTaskBackToAgent` (conflict, failed check, changes asked),
`UpdatePullRequestBranch` (behind), `WaitForChange` (old head, pending check, open discussion,
`manual`), else `MergePullRequest`. The `PullRequestSync` only reads the facts and acts.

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

- In `CheckingPullRequests` it runs `syncPullRequests(project)` once. The round reads
  `review.pollSeconds` and puts it in `PullRequestsChecked` (or `ForgeFailed`).
- `WaitingForForgeChanges` and `ForgeUnreachable` have a timeout of that many seconds. It sends
  `NextCheckIsDue`. Leaving the state stops it.
- The project run machine starts the review machine as a child when it starts. It sends
  `CheckPullRequestsNow` when an attempt ends, and `Pause` and `Resume` with its own.
- The child tells the parent `TasksChanged` (the parent wakes and starts ready tasks) and
  `ForgeAccessLost` (the parent pauses the project with the reason).
- `scheduler.status` gives the state as `ReviewStatus`.

## One step for each task

Each `syncPullRequests` reads the tasks of the project once and does at most one step for each. It
counts the steps in `PullRequestSyncReport`. A forge error stops the round.

```mermaid
flowchart TD
  V[verified] --> F{findPullRequestByBranch}
  F -- none --> O[openPullRequest] --> L[apply pr.linked]
  F -- found --> L
  R[in_review] --> G[readPullRequestFacts + open discussions]
  G --> C{state}
  C -- merged --> D[apply task.done merged] --> B[deleteTaskBranch]
  C -- closed --> X[apply task.failed]
  C -- open --> M{nextReviewStep}
  M -- MergePullRequest --> MG[squashMergePullRequest] --> D
  M -- UpdatePullRequestBranch --> UP[rebasePullRequestBranchOnBase]
  M -- SendTaskBackToAgent --> RW[apply task.rework.needed, or task.failed after 3 rounds]
  M -- WaitForChange --> WAIT[nothing now]
  DS[discarded, PR not closed] --> DF{readPullRequestFacts}
  DF -- open --> CL[closePullRequest with a comment] --> PC[apply pr.closed] --> DB[deleteTaskBranch]
  DF -- merged or closed --> PC
```

It looks for a PR on the branch before it opens one, so a crash between the two steps opens no
second PR (invariant 9).

## Back to the agent

The next attempt reads the reason and the details from the task's last `task.rework.needed`
(`lastReworkRequest`). The prompt gives the round, the reason and what to fix. For a conflict, the
agent merges the base branch with the message `chore: merge <base>`. The reasons are
`ReworkReason`: `conflict`, `checks-failed`, `changes-requested`.

## Crash windows

| Crash happens                                   | State left behind      | Recovery                                                                           |
| ----------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------- |
| After `task.verified`, before the PR            | Verified, no PR        | No PR on the branch, so the `PullRequestSync` opens one                            |
| After the PR, before `pr.linked`                | PR exists, not linked  | The `PullRequestSync` finds the PR by branch and applies `pr.linked`               |
| After the merge, before `task.done`             | Merged PR, `in_review` | The next check sees `merged` and applies `task.done`                               |
| A person merges while the daemon is off         | Merged PR              | The first round at start-up applies `task.done`                                    |
| After the rebase call, before CI finishes       | New head, M3 pending   | M3 waits for the checks of the new head                                            |
| Forge down                                      | Verified tasks wait    | Agents keep running; the review machine tries again later                          |
| A merge lands just after the task was discarded | Merged PR, `discarded` | The code is on `main`; the task stays `discarded`, and only `pr.closed` is applied |
| The task is discarded while its PR opens        | Open PR, no link       | The link is refused in its transaction; the PR closes in the same round            |
| After the PR, before `pr.linked`, then discard  | Open PR, `discarded`   | Known limit: nothing links the PR, so a person closes it                           |
