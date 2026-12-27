import type { ProjectId, SchedulerStatus } from "@agent-os/domain"
import { Context, type Effect } from "effect"

/**
 * Runs ready tasks with no command from the user (docs/execution.md, D1). The live
 * Layer starts one project run machine (XState) per project with the daemon. Each round checks
 * the PRs (`PullRequestSync`), then, to start ready tasks, it runs
 * `releaseTasksWithExpiredClaims`, `readyTasks` (R1 to R5), and `claim` while fewer than `execution.parallel`
 * attempts run on this device, then a `TaskRunner` attempt per claim. After an attempt it applies
 * the final change (D7). It runs a round on `wake` and every `review.pollSeconds`.
 * Each time a project's `SchedulerStatus` changes (pause, resume, an attempt starts or ends), it
 * publishes `SchedulerStatusChanged` to `DaemonEvents`.
 */
export class Scheduler extends Context.Service<
  Scheduler,
  {
    /** A task changed (for example `req plan` stored tasks, or an attempt ended): start ready tasks soon. */
    readonly wake: (project: ProjectId) => Effect.Effect<void>
    /**
     * Safety stop (`agent-os scheduler pause`): no new claims; attempts in flight stop and their tasks
     * are released. In memory: a daemon restart resumes.
     */
    readonly pause: (project: ProjectId) => Effect.Effect<SchedulerStatus>
    /** Also ends the wait for a usage limit, in every project: the user knows that it is over. */
    readonly resume: (project: ProjectId) => Effect.Effect<SchedulerStatus>
    readonly status: (project: ProjectId) => Effect.Effect<SchedulerStatus>
    /**
     * Claims ready tasks and starts their attempts once, for tests and the simulation suite.
     * Returns how many attempts started.
     */
    readonly claimAndStartReadyTasks: (project: ProjectId) => Effect.Effect<number>
  }
>()("@agent-os/daemon/execution/Scheduler") {}
