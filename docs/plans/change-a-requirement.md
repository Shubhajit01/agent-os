# Change a requirement (slice 8)

A locked requirement never changes. A change is a new requirement that **replaces** the old one.
Today nothing links the two: the old requirement's tasks keep running, and a plan of the new one
can fail V1 (two providers of one contract) against them.

Slice 8 adds the link and the clean-up:

1. `agent-os req change <old> "<what changes>"` starts a new draft that replaces `<old>`.
2. When the user locks the new draft, the old requirement's unfinished tasks become `discarded`,
   in the same transaction. The old requirement becomes `replaced`.
3. `req plan <new>` plans the new requirement. The planner sees what the old one already built.
4. The `Reconciler` closes the open PRs of the discarded tasks.

`agent-os req cancel <id>` does step 2 with no new requirement.

The `ChangeManager` interface exists (`planning/ChangeManager.ts`) but is written for the old
"revised version" model. Slice 8 rewrites it. No live Layer exists.

## What the user does

| Command                                | RPC                                      | What happens                                                                                                |
| -------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `agent-os req change <old> "<change>"` | `requirement.change`, `requirement.chat` | A new `draft` with `replaces: <old>`. The first turn gives the agent the old structured form and the change |
| `agent-os req chat <new> "<text>"`     | `requirement.chat`                       | As today                                                                                                    |
| `agent-os req lock <new>`              | `requirement.lock`                       | Locks the new one, discards the old one's unfinished tasks, marks it `replaced`                             |
| `agent-os req plan <new>`              | `requirement.plan`                       | As today, with the old requirement as context                                                               |
| `agent-os req cancel <id>`             | `requirement.cancel`                     | Discards the unfinished tasks; status `cancelled`                                                           |
| `agent-os req list`, `req show <id>`   | `requirement.list`, `requirement.get`    | Show `replaced by req_…` and `replaces req_…`                                                               |

## Decisions (proposed, for the owner)

| #   | Question                                                             | Recommendation                                                                                                                                                                                  |
| --- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | How does the user say "this is a change"?                            | `req change <old> "<change>"`. It is `req add` with a `replaces` link, and the first turn has the old structured form, so the user says only what is different.                                 |
| C2  | When does the old work stop?                                         | At `req lock` of the new requirement, in the same transaction. Lock is the user's "yes, this is the new truth". Not at `req plan`: old agents would keep working on old text until then.        |
| C3  | Which tasks are discarded?                                           | The unfinished ones: `planned`, `claimed`, `running`, `verified`, `in_review`. `done` tasks stay (their code is on `main`). `failed` stays `failed`.                                            |
| C4  | A running agent of a discarded task                                  | It stops at its next heartbeat (`ClaimLost`, at most `execution.heartbeatSeconds`). This is built: no new code. Its branch stays.                                                               |
| C5  | Open PR of a discarded task                                          | The `Reconciler` closes it with the comment "Discarded: replaced by req\_…" and applies `pr.closed`. The branch stays on the forge; the local branch goes (as R14).                             |
| C6  | Which requirements can be replaced or cancelled                      | `locked`, `planned`, `failed`, `blocked`. Not `draft` (chat more instead), not `done` (add a new one), not `replaced` or `cancelled` (change the newest one). One replacement each.             |
| C7  | Tasks of other requirements that need a contract of a discarded task | They keep waiting (they never started: D3). The new plan must provide those contracts: new check **V8** in `TaskGraph.derive`. `req cancel` is refused while such tasks exist, with their list. |
| C8  | What the planner gets for a replacement                              | The new requirement, the old structured form, the old `done` tasks (built, on `main`), and the contracts it must provide (C7). Discarded tasks are not in the open work.                        |
| C9  | Old requirement status                                               | New statuses `replaced` (with `replacedBy`) and `cancelled`. Both are final. The new requirement has `replaces`.                                                                                |

Specific questions:

- C1: is `req change` a good name, or `req add --replaces <old>`?
- C2: stop the old work at lock (recommended), or keep it running until the new plan is stored?
- C5: close the PR and keep the forge branch, or also delete the forge branch?
- C9: do you want `req cancel` in this slice, or later?

## Change, from chat to plan

```mermaid
sequenceDiagram
  actor U as User
  participant CLI
  participant D as Daemon RPC
  participant RR as RequirementRefinement
  participant CM as ChangeManager
  participant S as ProjectStateStore
  participant P as Planning
  participant RC as Reconciler
  U->>CLI: req change req_old "Use magic links, not passwords"
  CLI->>D: requirement.change project, req_old, text
  D->>S: req_old status in C6? else RequirementCannotBeReplaced
  D->>S: apply requirement.created {replaces: req_old} (draft)
  CLI->>D: requirement.chat (first turn has req_old's structured form)
  Note over U,RR: chat as today until a structured form is stored
  U->>CLI: req lock req_new
  CLI->>D: requirement.lock
  D->>RR: lock
  RR->>S: transaction
  RR->>S: apply requirement.locked req_new
  RR->>CM: discardUnfinishedWork(req_old, replacedBy req_new)
  CM->>S: apply task.discarded for each unfinished task of req_old
  CM->>S: apply requirement.replaced {requirement: req_old, by: req_new}
  RR->>S: commit
  Note over S: running attempts of req_old see ClaimLost at the next heartbeat
  U->>CLI: req plan req_new
  CLI->>D: requirement.plan
  D->>P: plan(project, req_new)
  P->>CM: replacementContext(req_new): old structured form, done tasks, mustProvide
  P->>P: Planner.plan(..., replacement), TaskGraph.derive (V1-V8)
  P->>S: transaction: task.planned + task.edge.added (also edges from waiting tasks of other requirements)
  RC->>RC: next round: discarded task with an open PR
  RC->>RC: ForgeApi.closePullRequest(pr, "Discarded: replaced by req_new")
  RC->>S: apply pr.closed
```

## What happens to each task of the old requirement

```mermaid
flowchart TD
  T{status at lock} -- done --> K[stays done: code on main, planner sees it]
  T -- failed --> F[stays failed]
  T -- planned or verified --> X[discarded]
  T -- claimed or running --> XR[discarded; the agent stops at the next heartbeat] --> B[branch stays]
  T -- in_review --> XP[discarded] --> C[Reconciler closes the PR, applies pr.closed]
```

## Tasks of other requirements (C7)

Task `b` of requirement B needs contract `api:auth` from task `a` of the old requirement A.
`a` is discarded, so `b` has an edge to a final task that is not `done`, and `b` waits.

- The new plan must provide `api:auth` (V8: "the plan must provide api:auth, which task b of
  req_B needs"). The store moves `b`'s edge from `a` to the new provider in the plan transaction.
- `req cancel A` is refused with `RequirementHasDependents [b]`. The user cancels or replaces B
  first.
- `tasks` shows `b` as "waiting for a replacement of req_A" until then.

## Interfaces

| Where                       | Change                                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| domain `Requirement.ts`     | `RequirementStatus` + `replaced`, `cancelled`. `ReplaceableRequirementStatus`, `FinalRequirementStatus`. `Requirement.replaces?`, `replacedBy?`                        |
| domain `Changes.ts`         | `requirement.created {replaces?}`, `requirement.replaced {requirement, by}`, `requirement.cancelled`, `pr.closed {task}`. `task.discarded {task}` loses `version`      |
| domain `Task.ts`            | `TaskPr.closedAt?` (set by `pr.closed`)                                                                                                                                |
| domain `Errors.ts`          | `RequirementCannotBeReplaced {requirement, status}`, `RequirementHasDependents {requirement, dependents}`                                                              |
| `ProjectStateStore`         | migration 8: `requirements.replaces`, `replaced_by`, `tasks.pr_closed_at`. A requirement ends only with no unfinished task left; `replaced` and `cancelled` stay final |
| `planning/ChangeManager.ts` | `startChange`, `discardWorkOfReplacedRequirement` (inside the lock transaction), `cancel`, `replacementContext`                                                        |
| `planning/Planner.ts`       | `plan({..., replacement?: ReplacementContext})`; `ContractToProvideAgain`                                                                                              |
| `RequirementRefinement`     | `lock` may fail with `RequirementCannotBeReplaced`                                                                                                                     |
| domain `TaskGraph.ts`       | `derive({..., contractsToProvideAgain})`: V8 (PR 3)                                                                                                                    |
| `forge/ForgeApi.ts`         | `closePullRequest(repo, number, comment)` (PR 6)                                                                                                                       |
| protocol `RequirementRpcs`  | `requirement.change`, `requirement.cancel` (PR 7)                                                                                                                      |

The last three come with their live code: a new method on an existing service needs its live
Layer in the same PR. The `version` column of `requirements` and `tasks` is still always 1. It
goes in a later cleanup.

## PR split

1. This plan.
2. Interfaces, with the Store part: migration 8 and the new changes.
3. V8 in `TaskGraph.derive` (fast-check tests).
4. `ChangeManagerLive`; `lock` uses it.
5. Planner: `ReplacementContext` in the prompt; edges from waiting tasks move to the new provider.
6. `ForgeApi.closePullRequest` (Gitea); the `Reconciler` closes PRs of discarded tasks.
7. RPC and CLI: `req change`, `req cancel`, `req list` and `req show` show the links.
8. Docs: into `requirements.md` and `planning.md`; this plan is deleted.

PRs 3 and 6 can go in parallel after 2.

## Crash and race windows

| Happens                                                | Result                                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Crash inside the lock transaction                      | Nothing changed: the new one is still a draft, the old work runs on                             |
| Crash after discard, before the PR is closed           | The next `Reconciler` round closes it (it looks for discarded tasks with an open PR)            |
| The `Reconciler` merges a PR just before the lock      | The task is `done` at lock time, so it stays `done`; the planner sees it as built               |
| The forge merges a PR after the lock (race)            | `task.done` is refused (final). The code is on `main`; the `Reconciler` logs it and adds a note |
| An agent of a discarded task pushes before `ClaimLost` | The push goes to its own branch only; nothing merges it                                         |
