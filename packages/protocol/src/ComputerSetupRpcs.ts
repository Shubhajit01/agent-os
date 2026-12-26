import { AgentName, ComputerSetup } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"
import { ForgeTarget } from "./ForgeRpcs.ts"

/** What the user chose on the wizard's page before "Install". The click is the consent. */
export const SetupChoices = Schema.Struct({
  forge: ForgeTarget,
  /** The agents to add, such as `claude`. One that is added already stays as it is. */
  agents: Schema.Array(AgentName),
})
export type SetupChoices = typeof SetupChoices.Type

// The guided setup of this computer (docs/plans/guided-setup.md).
export const ComputerSetupRpcs = RpcGroup.make(
  /**
   * What this computer needs and what the install does now: first the state now, then each change.
   * While a tab watches, the daemon also sees changes from outside, such as Docker that stopped.
   */
  Rpc.make("computerSetup.watch", { success: ComputerSetup, error: ApiError, stream: true }),
  /**
   * Installs and starts every part that is not ready. Answers at once: the install goes on in the
   * daemon, also when the tab closes, and `computerSetup.watch` shows it. While an install runs,
   * it changes nothing.
   */
  Rpc.make("computerSetup.install", { payload: SetupChoices }),
  /** Stops the install that runs. Finished parts stay; `computerSetup.install` does the rest. */
  Rpc.make("computerSetup.stopInstall"),
)
