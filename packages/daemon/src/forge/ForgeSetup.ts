import { Context, type Effect, Schema } from "effect"

export class ForgeSetupError extends Schema.TaggedError<ForgeSetupError>()("ForgeSetupError", {
  reason: Schema.String,
}) {}

export interface ForgeConnection {
  readonly provider: "gitea"
  readonly url: string
  readonly reachable: boolean
}

/**
 * Journey step 3 (`agent-os forge setup`): start a local Gitea in Docker or connect to one,
 * and keep its token on this device only.
 */
export class ForgeSetup extends Context.Service<
  ForgeSetup,
  {
    readonly setup: (input: {
      readonly provider: "gitea"
      readonly url: string | undefined
    }) => Effect.Effect<ForgeConnection, ForgeSetupError>
    readonly status: Effect.Effect<ReadonlyArray<ForgeConnection>>
  }
>()("@agent-os/daemon/forge/ForgeSetup") {}
