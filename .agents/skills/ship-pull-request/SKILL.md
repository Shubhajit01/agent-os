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
  [*] --> WaitingForReview: author opens the PR
  WaitingForReview --> FixingComments: CHANGES REQUESTED
  FixingComments --> WaitingForReview: author pushes
  WaitingForReview --> WaitingForShubhajit: ASK SHUBHAJIT
  WaitingForShubhajit --> WaitingForReview: answer is on the PR
  WaitingForReview --> Merged: ACCEPT
```

1. **Open the PR.** Run `bun run hooks` once in each clone, so that each push runs the checks. Merge
   the latest `main` into the branch. Read
   [the reviewer's list](../../agents/pull-request-reviewer.md) and fix what you find first. Write the
   description as that list asks. Not a draft: a draft means "on hold".
2. **Start the reviewer.** Start the `pull-request-reviewer` agent with the PR number and nothing
   else: no reasons, no hints. Always start a new one, never a fork of yourself. If the agent is not in
   your list, start a `general-purpose` agent with model `opus`, and tell it to follow
   `.agents/agents/pull-request-reviewer.md` for that PR number. Commit your work first, and do not
   touch the checkout until the reviewer is done.
3. **CHANGES REQUESTED.** Fix each comment, or answer it with a reason. Do not agree without a check.
   Reply in each thread with what you did. Do not resolve threads: the reviewer does. Push, then go to
   step 2.
4. **ASK SHUBHAJIT.** Ask that one question with a decision card, and continue with other work. Put
   the answer on the PR as a comment, change the code if the answer needs it, then go to step 2.
5. **ACCEPT.** Run `bun run merge-accepted-pull-request <n>`. It merges only the commit that was
   accepted. If it refuses, do what it says. Do not merge in another way.
6. **Tell Shubhajit** in one or two lines: what merged, the link, and the "Later" points.

Shubhajit approved these merges, and this way to decide, on 2026-12-23. A PR that they
put on hold does not merge, also when it is accepted.
