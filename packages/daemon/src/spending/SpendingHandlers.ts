import { SpendingRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { Spending } from "./Spending.ts"

const toSpendingApiError = (error: TaggedFailure) => toApiError(error, "named")

/** Handlers for `SpendingRpcs`. Transport-free. */
export const SpendingHandlersLive = SpendingRpcs.toLayer(
  Effect.gen(function* () {
    const spending = yield* Spending
    return {
      "spending.overview": ({ period, timeZone }) =>
        spending.overview(period, timeZone).pipe(Effect.mapError(toSpendingApiError)),
      "spending.ofProject": ({ project }) =>
        spending.ofProject(project).pipe(Effect.mapError(toSpendingApiError)),
    }
  }),
)
