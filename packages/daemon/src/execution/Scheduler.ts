import type { ProjectId, RunStatus } from "@agent-os/domain"
import { Context, type Effect } from "effect"

/**
 * Runs ready tasks with no command from the user (docs/plans/task-execution.md, D1). The live
 * Layer starts one loop per project with the daemon. Each pass: `expireStale`, `readyTasks`
 * (R1 to R5), `claim` while fewer than `execution.parallel` attempts run on this device, then
 * a `TaskRunner` attempt per claim. After an attempt it applies the final change (D7).
 * A pass runs on `wake` and every 30 s.
 */
export class Scheduler extends Context.Service<
  Scheduler,
  {
    /** A task changed (for example `req plan` stored tasks, or an attempt ended): run a pass soon. */
    readonly wake: (project: ProjectId) => Effect.Effect<void>
    /**
     * Safety stop (`agent-os run pause`): no new claims; attempts in flight stop and their tasks
     * are released. In memory: a daemon restart resumes.
     */
    readonly pause: (project: ProjectId, reason: string) => Effect.Effect<RunStatus>
    readonly resume: (project: ProjectId) => Effect.Effect<RunStatus>
    readonly status: (project: ProjectId) => Effect.Effect<RunStatus>
    /** One pass, for tests and the simulation suite. Returns how many attempts started. */
    readonly tick: (project: ProjectId) => Effect.Effect<number>
  }
>()("@agent-os/daemon/execution/Scheduler") {}
