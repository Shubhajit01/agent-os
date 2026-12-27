import { AgentName, ComputerSetup } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"
import { ForgeTarget } from "./ForgeRpcs.ts"

/** What the user chose on the wizard's page before "Install". The click is the consent. */
export const SetupChoices = Schema.Struct({
  /**
   * The forge to connect. Left out: the connected forge stays, and a managed one starts again when
   * it is stopped. So nobody types the token of their own Gitea a second time.
   */
  forge: Schema.optionalKey(ForgeTarget),
  /**
   * The agents to make ready, such as `claude`: Agent OS adds one that is missing, and opens the
   * browser sign-in of one that has no login.
   */
  agents: Schema.Array(AgentName),
})
export type SetupChoices = typeof SetupChoices.Type

// The guided setup of this computer (docs/setup.md).
export const ComputerSetupRpcs = RpcGroup.make(
  /**
   * What this computer needs and what the install does now: first the state now, then each change.
   * While a tab watches, the daemon also sees changes from outside, such as a managed forge that stopped.
   */
  Rpc.make("computerSetup.watch", { success: ComputerSetup, stream: true }),
  /**
   * Installs and starts every part that is not ready. Answers at once: the install goes on in the
   * daemon, also when the tab closes, and `computerSetup.watch` shows it. A part or an agent that
   * installs already goes on; the others join.
   */
  Rpc.make("computerSetup.install", { payload: SetupChoices }),
  /**
   * Opens the sign-in page of an agent that refused a message, and answers when the user is signed
   * in. Fails with code `AgentSignInFailed`. A second call opens the page again: the first one then
   * fails. The sign-in goes on when the tab closes, and `computerSetup.watch` shows it.
   */
  Rpc.make("computerSetup.signIn", { payload: { agent: AgentName }, error: ApiError }),
  /** Stops every part and agent that installs. Finished parts stay; `computerSetup.install` does the rest. */
  Rpc.make("computerSetup.stopInstall"),
)
