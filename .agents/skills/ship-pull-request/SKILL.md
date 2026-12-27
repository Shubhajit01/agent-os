---

name: ship-pull-request
description: Take a finished change in agent-os to main. Open the PR, let another Claude review it, fix its comments, merge after it accepts. Use for every PR in this repo.
---

# Ship a pull request

You are the author. Another Claude reviews in the place of Shubhajit. You never judge your own PR.

**Product decisions.** While you build, take the option that you recommend, if it agrees with
[our philosophy](../../agents/pull-request-reviewer.md#our-philosophy). Write each decision and its
reason in the PR description. If the best option goes against the philosophy, ask Shubhajit first.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> ChoosingReview: author opens the PR
  ChoosingReview --> Merged: no reviewer
  ChoosingReview --> WaitingForReview: sonnet or opus
  WaitingForReview --> FixingSmallPoints: ACCEPT AFTER FIXES
  FixingSmallPoints --> Merged: author fixes and merges
  WaitingForReview --> FixingComments: CHANGES REQUESTED
  FixingComments --> WaitingForSecondReview: author pushes
  WaitingForSecondReview --> FixingComments: CHANGES REQUESTED (bug or safety)
  WaitingForSecondReview --> FixingSmallPoints: ACCEPT AFTER FIXES
  WaitingForReview --> Merged: ACCEPT
  WaitingForSecondReview --> Merged: ACCEPT
  WaitingForReview --> WaitingForShubhajit: ASK SHUBHAJIT
  WaitingForSecondReview --> WaitingForShubhajit: ASK SHUBHAJIT
  WaitingForShubhajit --> WaitingForSecondReview: answer is on the PR
```

1. **Open the PR.** Run `bun run hooks` once in each clone: each push then runs the checks and records
   the commit that passed. Merge the latest `main` into the branch. Read
   [the reviewer's list](../../agents/pull-request-reviewer.md) and fix what you find first. Write the
   description as that list asks. Not a draft: a draft means "on hold". Do not subscribe to the PR:
   the reviewer answers here, and GitHub CI is paused.
2. **Choose the review.** Run `bun run choose-review <n>`. `no reviewer` (under 100 changed lines, and
   no risky file): go to step 6. `sonnet` or `opus`: start the `pull-request-reviewer` agent with that
   model and the PR number, and nothing else: no reasons, no hints. Never a fork of yourself. If the
   agent is not in your list, start a `general-purpose` agent with that model, and tell it to follow
   `.agents/agents/pull-request-reviewer.md`. Commit your work first, and do not touch the checkout
   until the reviewer is done.
3. **CHANGES REQUESTED.** Fix each comment, or answer it with a reason. Do not agree without a check.
   Reply in each thread with what you did. Do not resolve threads. Push, then start the
   `pull-request-second-reviewer` agent with the PR number. Do not start the first reviewer again.
4. **ACCEPT AFTER FIXES.** Fix each point, reply in its thread, and resolve it
   (`gh api -X POST repos/shubhajit01/agent-os/pulls/<n>/ccr/comments/<comment id>/resolve`). Push,
   then go to step 6. No new review.
5. **ASK SHUBHAJIT.** Ask that one question with a decision card, and continue with other work. Put
   the answer on the PR as a comment, change the code if the answer needs it, then start the second
   reviewer.
6. **Merge.** Run `bun run merge-accepted-pull-request <n>`. If it says that the checks did not pass
   on the commit, run `bun run ci` on it. After an ACCEPT, a clean merge of `main` needs no new review.
   If it refuses for another reason, do what it says. Do not merge in another way.
7. **Tell Shubhajit** in one or two lines: what merged, the link, and the "Later" points.

Shubhajit approved these merges, and this way to decide, on 2026-12-23, and the lighter review on
2026-12-27. A PR that they put on hold does not merge, also when it is accepted.
