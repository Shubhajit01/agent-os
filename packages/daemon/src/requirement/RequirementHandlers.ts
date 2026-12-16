import { RequirementRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { Discussions } from "./Discussions.ts"
import { Requirements } from "./Requirements.ts"

/** Every requirement and discussion error is `ApiError` with `code` = the tag. */
const toRequirementApiError = (e: TaggedFailure) => toApiError(e, "named")

/**
 * Handlers for `requirement.*` and `discussion.*` (flows 5a to 5c in
 * docs/slice5-requirements.md). Transport-free: every server Layer shares them.
 */
export const RequirementHandlersLive = RequirementRpcs.toLayer(
  Effect.gen(function* () {
    const requirements = yield* Requirements
    const discussions = yield* Discussions
    return {
      "requirement.add": ({ project, text }) =>
        requirements.add(project, text).pipe(Effect.mapError(toRequirementApiError)),
      "requirement.list": ({ project }) =>
        requirements.list(project).pipe(Effect.mapError(toRequirementApiError)),
      "requirement.get": ({ project, requirement }) =>
        requirements.get(project, requirement).pipe(Effect.mapError(toRequirementApiError)),
      "discussion.list": ({ project }) =>
        discussions.listOpen(project).pipe(Effect.mapError(toRequirementApiError)),
      "discussion.answer": ({ project, discussion, answer }) =>
        discussions
          .answer(project, discussion, answer)
          .pipe(Effect.mapError(toRequirementApiError)),
    }
  }),
)
