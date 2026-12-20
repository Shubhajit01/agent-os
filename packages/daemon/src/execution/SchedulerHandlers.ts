import { SchedulerRpcs } from "@agent-os/protocol"
import { Effect } from "effect"
import { Scheduler } from "./Scheduler.ts"

/** Handlers for `SchedulerRpcs` (docs/plans/task-execution.md). Transport-free. */
export const SchedulerHandlersLive = SchedulerRpcs.toLayer(
  Effect.gen(function* () {
    const scheduler = yield* Scheduler
    return {
      "scheduler.status": ({ project }) => scheduler.status(project),
      "scheduler.pause": ({ project }) => scheduler.pause(project, "paused by the user"),
      "scheduler.resume": ({ project }) => scheduler.resume(project),
    }
  }),
)
