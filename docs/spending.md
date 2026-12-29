# Spending

What the coding agents cost. Every number comes from the agent itself: Agent OS has no price list
and converts no currency. `SpendingRpcs` reads it.

## What an agent reports

`AgentRuntimeAcp` offers the ACP client capability `session.tokenUsage` and reads two updates:

| Update                         | What it says                                      | Claude Code | Codex |
| ------------------------------ | ------------------------------------------------- | ----------- | ----- |
| `token_usage`                  | The tokens of one model call                      | yes         | yes   |
| `usage_update.cumulativeUsage` | All tokens of the session, with its subagents     | yes         | no    |
| `usage_update.cost`            | The cost of the session so far, with its currency | yes, in USD | no    |

- **The cost is an estimate.** Claude Code computes it from its own price list, at API prices. For a
  user who signs in with a subscription it is what the same work would cost through the API, not a
  charge. ACP does not say how the user pays, so the GUI says "estimate" for everyone.
- **No cost is not zero.** A run whose agent gives no cost has tokens only. Totals count such runs in
  `runsWithoutCost`.
- The running total and the sum of the calls count the same tokens. `usageSoFar` (`AcpUsage.ts`)
  takes the larger one and never adds them.
- **A resumed session** (the requirement chat and the chat with a project): Claude Code goes on from the total and cost that it had,
  so the driver subtracts them (`ResumableSession.runningTotal`). Each run then has only its own usage. If
  the first total shows that Claude Code started from zero, nothing is subtracted.
- A total that goes down is not used: an agent that crashes can report 0 at its end.
- The two token fields are not stable in ACP yet, so the driver imports the SDK's `/unstable` entry. An
  older adapter sends no tokens; its cost still counts.

## How a run is saved

A run is one start of an agent: one reply in a requirement chat or in the chat of a project, one plan, or one attempt of a task.
`AgentRuntime.open` needs a `recordUsage`, so no use case can open a session that is not counted.

```mermaid
sequenceDiagram
  participant U as Use case (chat, planning, task attempt)
  participant S as Spending
  participant R as AgentRuntime
  participant A as Agent
  U->>S: recorderForNewRun project, agent, work
  U->>R: open with recordUsage
  loop while the agent works
    A-->>R: token_usage, usage_update
    R->>S: recordUsage: the usage so far, the model in use
    S->>S: insert or update the run in agent_runs
    S-->>S: publish SpendingChanged
  end
  U->>R: the session closes, or is stopped
  R->>S: recordUsage: the last usage
```

- A stopped turn (the daemon stops, the claim is lost) records what it used until then. After a crash
  of the daemon, the last saved usage stays.
- Failed attempts cost money too, so they count.
- A save that fails is logged and never stops the agent.
- Runs from before this table existed are not known, so they are not counted.

`agent_runs` has `id`, `project`, `agent`, `work` (JSON of `AgentWork`), `started_at`, `usage` (JSON
of `AgentUsage`: also the tokens read from and written to the cache) and `model_in_use` (JSON of
`ModelInUse`: the model, effort and tier; empty for older runs). The model is the real name that the
agent reports, the one with the most tokens if there are several; Codex names none, so its chosen
option value is saved. `projects forget` keeps the rows: the money is spent. They hold no text of
your work. `agent-os uninstall` deletes them with the database.

## What the RPCs give

| RPC                  | Gives                                                                                                                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spending.overview`  | All work on the device in the last 7 days, 30 days or 12 months: totals, the part of failed attempts, how many tasks were merged, one interval per day (or month), and totals by work, agent, project and requirement, not ranked |
| `spending.ofProject` | The total of each requirement (chat, plan, all attempts) with its total by work, and of each task with its total by attempt and the model and effort of each attempt's newest run, from the first run                             |

- `timeZone` in `spending.overview` is the reader's. It decides when a day starts. A run counts in the
  day in which it started.
- A total has one amount for each currency, the largest first.

## Plan limits

With a subscription, the money is not what the user pays. What counts is how much of the plan is used.
`agent.planLimits` asks the agent for it and saves nothing:

| Agent       | What it gives                                                                                 |
| ----------- | --------------------------------------------------------------------------------------------- |
| Claude Code | The 5-hour limit, the weekly limits (all models, and one model), extra usage in money when on |
| Codex       | The limits of the plan (such as weekly), and the credit balance or monthly spend limit        |

- Each limit has the percentage used, when it resets, how long it counts (`windowMinutes`; none for a
  monthly limit), and `WithinLimit`, `NearLimit` or `LimitReached`.
  A value that the agent does not give is absent, never 0.
- The limits belong to the account: work outside Agent OS and on other computers counts too. No agent
  says how much of the plan one task used.
- Each group of limits is `Available` or `UsedUp`. Codex can refuse work below 100 percent, or give a
  used-up credit balance with no limit in it, so the group has its own status.
- No limits in the answer has three causes: the user pays with an API key, the adapter is too old to
  tell, or Claude Code could not read its usage in 5 seconds. So it does not prove an API key.
- The agent starts for each question and gets no prompt, so it costs nothing. Claude Code answers only
  in a session, so Agent OS opens one in its home folder.
- Not yet checked with a real sign-in, only with the fake agent and the code of the adapters
  (`claude-agent-acp` 0.120.1, `codex-acp` 2.18.0).

## Where the GUI shows it

**Beside each requirement and task** (`TokensUsed`, `TokensUsedWithDetails`): the rows of Home,
Requirements and Tasks, the requirement panel, the task graph with its cards, and a task's detail.

- It is the total from the first run until now, from `spending.ofProject`: the chat, the plans and every
  attempt for a requirement; every attempt for a task.
- It shows tokens, never money: with a subscription, the cost is not what the user pays, and no agent says
  how much of the plan one task used. With no agent work yet, nothing shows.
- On hover (and on focus for "2M tokens used"), a tip shows where the tokens went (`DetailsTip`): for a
  requirement, its requirement chats, planning and tasks; for a task, each attempt; then the total.
- A task's detail also shows the model and effort of its current attempt (`ModelAndEffortInUse`), from the
  newest run of that attempt. Nothing shows until the agent reports its first usage.
- The app layout holds one `AgentSpending` for all of them. It loads apart from the pages, so a page never
  waits for an amount and never loads again for one. When the amounts cannot be read, they do not show
  and the pages still work.

**The Usage page** (`features/usage`, `/usage`) has two views, "Tokens" (at the start) and "Limits".

"Limits" (`PlanLimitsSection`) shows a card for each limit of each agent (`LimitBar`):

- What is left, in big figures ("58% left"), and a thick bar. The hatched part is used. A limit in money
  also says "$12.40 of $50.00".
- On the bar, the time until the reset ("Resets in 3h 59m"), and a line at what would be left now at an
  even pace. A limit with no window or no reset time has no line.
- The bar has the color of the agent: orange for Claude Code, indigo for Codex. The "left" figure is
  amber from 80 percent used, or when the agent warns. At the limit, the figure and the bar are red.
- Each agent shows as soon as it answers. One answer counts as new for a minute, and an open page asks
  again every 5 minutes, and when the user comes back to the tab. A hidden tab asks nothing, because each question starts the agent.
- A group with nothing to count is left out: Codex calls the credits of a user who bought none "used up",
  while the plan still works.
- An agent with no limits says "No plan limits given. An API key has none." An agent that is not
  signed in shows the command to sign in (`AgentSignInSteps`). Another agent that cannot answer shows the reason.

"Tokens" shows what the agents used in one period: the last 7 days, 30 days (at the start) or 12 months.

- The chart, the bars and the list count one thing at a time: tokens (at the start), or a currency that
  the user picks.
- The limits and the money read the same answers (`createPlanLimitsOfAgents`), so they always agree.
- Money shows only when each agent that gave a cost has answered that it has no plan limits
  (`costsAreOnlyOf`). One agent with a plan hides it, because the total would mix money that the user pays
  with money that they do not. An agent that cannot answer, or that was removed, hides it too.
- **Each merged task** is all agent work of the period, with chats, planning and failed attempts, divided by the
  tasks that were merged in the period. A removed project has no history any more, so its merged tasks do not
  count, but its spending does.
- **Failed attempts** is what went into attempts that the agent or the checks failed (`failedAttemptsIn`, from the
  task's history, so it also works for older runs). A stopped attempt is not in it.
  Both show money only when the page shows money, else tokens.
- The daemon ranks nothing, because amounts in two currencies cannot be compared. The page ranks by
  what the user looks at.
- In money, work whose agents gave no cost shows "No cost given" everywhere, also in the chart. `$0.00` means that no
  agent did such work. A cost below one cent shows
  `<$0.01`.
- The spending of a removed project shows as "Removed project".
- It loads again after each event of `daemon.watch`, `SpendingChanged` too
  (`createSpendingChangeCount`), so the numbers grow while an agent works.
