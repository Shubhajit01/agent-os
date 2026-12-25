import { PermissionRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { Permissions } from "./Permissions.ts"

const toPermissionApiError = (error: TaggedFailure) => toApiError(error, "named")

/** Handlers for `PermissionRpcs`: what agents may do in a project. Transport-free. */
export const PermissionHandlersLive = PermissionRpcs.toLayer(
  Effect.gen(function* () {
    const permissions = yield* Permissions
    return {
      "permission.overview": ({ project }) =>
        permissions.overview(project).pipe(Effect.mapError(toPermissionApiError)),
      "permission.answer": ({ request, answer }) =>
        permissions.answer(request, answer).pipe(Effect.mapError(toPermissionApiError)),
      "permission.revoke": ({ rule }) =>
        permissions.revoke(rule).pipe(Effect.mapError(toPermissionApiError)),
      "permission.setAutonomy": ({ project, autonomy }) =>
        permissions.setAutonomy(project, autonomy).pipe(Effect.mapError(toPermissionApiError)),
    }
  }),
)
