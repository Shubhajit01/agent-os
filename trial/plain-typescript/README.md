# Trial: plain TypeScript instead of Effect (do not merge)

Two parts of the daemon, written again without Effect, to compare the two styles:

- `requirementLock.ts`: `agent-os req lock`. Same work as `RequirementRefinementLive.lock`.
- `taskAttempt.ts`: one agent run of a task. Same work as `runAgentTurn` and `run` in
  `TaskRunnerLive`, without the checks after the turn (the same code in both styles).

Services are function arguments (`makeX(dependencies)`). Expected errors are `Result` values.
Stop and cleanup use `AbortSignal` and `try`/`finally`. The fakes in `fakes.ts` stand in for
SQLite, the agent and git.

Run: `bun test trial/` and `bunx tsc -p trial/plain-typescript`.
