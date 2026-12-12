import type { ProjectId } from "@agent-os/domain"
import { Context, type Effect } from "effect"

/**
 * Journey step 8. Loop: read ready tasks, claim, hand to the TaskRunner, up to a limit
 * of parallel attempts per device. Runs until the daemon stops.
 */
export class Scheduler extends Context.Service<
  Scheduler,
  {
    readonly start: (project: ProjectId) => Effect.Effect<void>
    readonly stop: (project: ProjectId) => Effect.Effect<void>
    /** One pass, for tests and the simulation suite. Returns how many attempts started. */
    readonly tick: (project: ProjectId) => Effect.Effect<number>
  }
>()("@agent-os/daemon/execution/Scheduler") {}
