import { ProjectId, ProjectSpending, SpendingOverview, SpendingPeriod } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// What the agents cost (docs/spending.md). Handlers: the `spending` feature (`SpendingHandlers`).

export const SpendingRpcs = RpcGroup.make(
  /** The Spending page of the GUI: all agent work on this device in the period. */
  Rpc.make("spending.overview", {
    payload: {
      period: SpendingPeriod,
      /** Where the reader is: it decides when a day starts. */
      timeZone: Schema.TimeZoneNamedFromString,
    },
    success: SpendingOverview,
    error: ApiError,
  }),
  /** The amounts beside the requirements and tasks of one project. An unknown project has none. */
  Rpc.make("spending.ofProject", {
    payload: { project: ProjectId },
    success: ProjectSpending,
    error: ApiError,
  }),
)
