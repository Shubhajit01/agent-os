import { RequirementRefinementRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { RequirementRefinement } from "./RequirementRefinement.ts"

/** Every refinement error (requirement, agent, state) is `ApiError` with `code` = the tag. */
const toRefinementApiError = (e: TaggedFailure) => toApiError(e, "named")

/**
 * Handlers for `requirement.chat`, `requirement.messages` and `requirement.lock`
 * (docs/requirement-refinement.md). Transport-free: every server Layer shares them.
 */
export const RequirementRefinementHandlersLive = RequirementRefinementRpcs.toLayer(
  Effect.gen(function* () {
    const refinement = yield* RequirementRefinement
    return {
      "requirement.chat": ({ project, requirement, text }) =>
        refinement.chat(project, requirement, text).pipe(Effect.mapError(toRefinementApiError)),
      "requirement.messages": ({ project, requirement }) =>
        refinement.messages(project, requirement).pipe(Effect.mapError(toRefinementApiError)),
      "requirement.lock": ({ project, requirement }) =>
        refinement.lock(project, requirement).pipe(Effect.mapError(toRefinementApiError)),
    }
  }),
)
