import { RequirementRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { ChangeManager } from "../planning/index.ts"
import { Discussions } from "./Discussions.ts"
import { Requirements } from "./Requirements.ts"

/** Every requirement and discussion error is `ApiError` with `code` = the tag. */
const toRequirementApiError = (e: TaggedFailure) => toApiError(e, "named")

/**
 * Handlers for `requirement.*` and `discussion.*` (docs/requirements.md). `requirement.change`
 * and `requirement.cancel` go to `ChangeManager`. Transport-free: every server Layer shares them.
 */
export const RequirementHandlersLive = RequirementRpcs.toLayer(
  Effect.gen(function* () {
    const requirements = yield* Requirements
    const discussions = yield* Discussions
    const changes = yield* ChangeManager
    return {
      "requirement.add": ({ project, text, ...ownModelSettings }) =>
        requirements
          .add(project, text, ownModelSettings)
          .pipe(Effect.mapError(toRequirementApiError)),
      "requirement.change": ({ project, requirement, text, ...ownModelSettings }) =>
        changes
          .startChange(project, requirement, text, ownModelSettings)
          .pipe(Effect.mapError(toRequirementApiError)),
      "requirement.cancel": ({ project, requirement }) =>
        changes.cancel(project, requirement).pipe(Effect.mapError(toRequirementApiError)),
      "requirement.rename": ({ project, requirement, name }) =>
        requirements
          .changeName(project, requirement, name)
          .pipe(Effect.mapError(toRequirementApiError)),
      "requirement.changeEffortLimit": ({ project, requirement, effortLimit }) =>
        requirements
          .changeEffortLimit(project, requirement, effortLimit)
          .pipe(Effect.mapError(toRequirementApiError)),
      "requirement.changeModelChoice": ({ project, requirement, modelChoice }) =>
        requirements
          .changeModelChoice(project, requirement, modelChoice)
          .pipe(Effect.mapError(toRequirementApiError)),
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
