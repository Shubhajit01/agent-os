import { PlanningRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { Scheduler } from "../execution/index.ts"
import { Planning } from "./Planning.ts"

/** Every planning error (requirement, plan, agent, state) is `ApiError` with `code` = the tag. */
const toPlanningApiError = (e: TaggedFailure) => toApiError(e, "named")

/**
 * Handlers for `requirement.plan`, `requirement.approvePlan` and `task.list` (docs/planning.md).
 * Transport-free: every server Layer shares them. A new or approved plan wakes the `Scheduler`:
 * its ready tasks start at once.
 */
export const PlanningHandlersLive = PlanningRpcs.toLayer(
  Effect.gen(function* () {
    const planning = yield* Planning
    const scheduler = yield* Scheduler
    return {
      "requirement.plan": ({ project, requirement }) =>
        planning.planRequirement(project, requirement).pipe(
          Effect.tap(() => scheduler.wake(project)),
          Effect.mapError(toPlanningApiError),
        ),
      "requirement.approvePlan": ({ project, requirement }) =>
        planning.approvePlan(project, requirement).pipe(
          Effect.tap(() => scheduler.wake(project)),
          Effect.mapError(toPlanningApiError),
        ),
      "task.list": ({ project }) =>
        planning.tasks(project).pipe(Effect.mapError(toPlanningApiError)),
    }
  }),
)
