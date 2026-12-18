import { PlanningRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { Planning } from "./Planning.ts"

/** Every planning error (requirement, plan, agent, state) is `ApiError` with `code` = the tag. */
const toPlanningApiError = (e: TaggedFailure) => toApiError(e, "named")

/**
 * Handlers for `requirement.plan` and `task.list` (docs/slice6-planning.md). Transport-free:
 * every server Layer shares them.
 */
export const PlanningHandlersLive = PlanningRpcs.toLayer(
  Effect.gen(function* () {
    const planning = yield* Planning
    return {
      "requirement.plan": ({ project, requirement }) =>
        planning.plan(project, requirement).pipe(Effect.mapError(toPlanningApiError)),
      "task.list": ({ project }) =>
        planning.tasks(project).pipe(Effect.mapError(toPlanningApiError)),
    }
  }),
)
