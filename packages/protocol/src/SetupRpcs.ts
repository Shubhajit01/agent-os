import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Setup from the GUI (docs/plans/local-gui.md, D7). A daemon with no home folder serves only
// this group. Handlers: the `device` feature (`DeviceGuard` keeps the consent). Not served yet.

export const SetupStatus = Schema.Union([
  /** No home folder yet. The page shows what setup makes, and a button to accept. */
  Schema.TaggedStruct("WaitingForConsent", { home: Schema.String }),
  Schema.TaggedStruct("Ready", { home: Schema.String }),
])
export type SetupStatus = typeof SetupStatus.Type

export const SetupRpcs = RpcGroup.make(
  Rpc.make("setup.status", { success: SetupStatus, error: ApiError }),
  /**
   * The user clicked "Set up": the same yes as the prompt of `agent-os setup`. Makes the home
   * folder, then the daemon starts in full.
   */
  Rpc.make("setup.accept", { success: SetupStatus, error: ApiError }),
)
