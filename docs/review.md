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

Code: `execution/PullRequestSync.ts`, `execution/live/PullRequestSyncLive.ts`, `execution/live/ProjectRunMachine.ts`,
`domain/Review.ts`, `domain/MergeProblems.ts`, and the PR calls of `ForgeApi`.

## What the user does

| Command                                 | RPC                | What happens                                                           |
| --------------------------------------- | ------------------ | ---------------------------------------------------------------------- |
| none                                    |                    | PRs open, merge, and dependents start on their own                     |
| `agent-os tasks`                        | `task.list`        | Each task with its PR number and link, and how many times it went back |
| `agent-os scheduler status`             | `scheduler.status` | Also the PR side of the project run machine (`review`)                 |
| `agent-os settings set review.merge …`  | `settings.set`     | `auto` (default) or `manual` (a person merges in the forge)            |
| `agent-os scheduler pause`              | `scheduler.pause`  | No round runs, so no PR opens and nothing merges                       |
| Forge web UI: "Request changes" on a PR |                    | M5 fails: the task goes back to the agent with the review comments     |

## Rules

| #   | Topic                            | Rule                                                                                                                                                                                                                              |
| --- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Who merges                       | The `PullRequestSync`, when M1 to M6 pass and `review.merge` is `auto`. With `manual`, a person merges in the forge and the `PullRequestSync` sees the merge.                                                                     |
| R3  | M3 with no CI                    | Required checks are the status contexts of the base branch protection. No required check: M3 passes. A pending check waits; a failed one sends the task back.                                                                     |
| R4  | How it merges                    | Squash, with the PR title as the commit subject, at the head that was checked (`expectedHead`). The forge deletes the branch after the merge.                                                                                     |
| R5  | The base branch moved            | No conflict: the forge rebases the PR branch on the base (`rebasePullRequestBranchOnBase`), and M3 waits for the checks of the new head. Conflict: the task goes back to the agent.                                               |
| R6  | Back to the agent                | The change `task.rework.needed {task, reason, details}`: `in_review` to `planned`; the PR and branch stay. The next attempt resumes the branch and has the reason in its prompt.                                                  |
| R7  | Rework rounds                    | `MAX_REWORK_ROUNDS` is 3, counted in `rework_rounds` (not the attempt count). The next need fails the task.                                                                                                                       |
| R8  | A person closes the PR           | `task.failed` with the note "PR closed with no merge". The requirement then fails. The user can retry the task (R15).                                                                                                             |
| R9  | PR title and body                | The agent gives `pullRequestTitle` in `RunOutcome` (Conventional Commits; if it is not, the runner uses `chore: ` and the title of the task). `task.verified` stores the title and the body (summary and criteria with evidence). |
| R10 | Where the `PullRequestSync` runs | In each round of the project run machine, before ready tasks start.                                                                                                                                                               |
| R11 | When it runs                     | In each round: at start, on a wake (for example when an attempt ends), and every `review.pollSeconds` (default 30, minimum 5).                                                                                                    |
| R12 | Forge errors                     | A `ForgeApiError`: the next round tries again. No forge connection or token: the project pauses with the reason.                                                                                                                  |
| R13 | Proof of a merge                 | The forge's `merged` state and merge commit only.                                                                                                                                                                                 |
| R14 | Clean up after `done`            | After `task.done`, `TaskWorktrees.deleteTaskBranch` deletes the local branch `agent-os/<task>` and its remote-tracking ref. An error is only logged. The work tree goes after each attempt.                                       |
| R15 | The user retries a failed task   | A PR that a person closed opens again (`reopenPullRequest`) at the start of each attempt, before the agent, so the forge sees the next push and the task keeps one PR.                                                            |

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

## When the PRs are checked

There is no machine of its own for the review. Each round of the project run machine
([execution.md](execution.md#state-machine)) runs `syncPullRequests(project)` first, then starts
ready tasks. So tasks that a merge makes ready start in the same round.

- A `ForgeApiError` is logged; the round still starts ready tasks, and the next round tries again.
  `scheduler.status` shows it as `ForgeUnreachable`.
- No forge connection or token (`ForgeNotConnected`, `ForgeConnectionStoreError`): the round starts
  no task and the project pauses with the reason.
- `scheduler.status` gives the state of the project run machine as `ReviewStatus`:
  `CheckingPullRequests` during a round, `WaitingForForgeChanges` or `ForgeUnreachable` between
  rounds, `Paused`.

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
(`lastReworkRequest`). The prompt gives the round, the reason and what to fix. The reasons are
`ReworkReason`: `conflict`, `checks-failed`, `changes-requested`.

For a failed check, the prompt also has the end of its CI log, so the agent does not look for the
failure itself. The `PullRequestSync` reads it when it sends the task back
(`ForgeApi.readLogsOfFailedChecks`: at most 3 logs, 80 lines each) and stores it in
`task.rework.needed` (`failedCheckLogs`). Only Gitea Actions jobs have a log here. A log that the
forge cannot give does not stop the rework.

For a conflict, the runner first fetches the base branch and merges it into the work tree, with no
commit (`mergeWithoutCommit`). The prompt names only the files with a conflict, and the agent
resolves them. When no file has a conflict, the rework has no other problem and the install and the checks of the project pass ([execution.md](execution.md), D13), no agent runs: the
runner commits the merge (`chore: merge <base>`), pushes it and records `task.verified` with the PR
text of the last time.

## Crash windows

| Crash happens                                   | State left behind      | Recovery                                                                           |
| ----------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------- |
| After `task.verified`, before the PR            | Verified, no PR        | No PR on the branch, so the `PullRequestSync` opens one                            |
| After the PR, before `pr.linked`                | PR exists, not linked  | The `PullRequestSync` finds the PR by branch and applies `pr.linked`               |
| After the merge, before `task.done`             | Merged PR, `in_review` | The next check sees `merged` and applies `task.done`                               |
| A person merges while the daemon is off         | Merged PR              | The first round at start-up applies `task.done`                                    |
| After the rebase call, before CI finishes       | New head, M3 pending   | M3 waits for the checks of the new head                                            |
| Forge down                                      | Verified tasks wait    | Agents keep running; the next round tries again                                    |
| A merge lands just after the task was discarded | Merged PR, `discarded` | The code is on `main`; the task stays `discarded`, and only `pr.closed` is applied |
| The task is discarded while its PR opens        | Open PR, no link       | The link is refused in its transaction; the PR closes in the same round            |
| After the PR, before `pr.linked`, then discard  | Open PR, `discarded`   | Known limit: nothing links the PR, so a person closes it                           |
