import { ComputerSetupRpcs, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { SetupInstaller } from "./SetupInstaller.ts"

/** Handlers for `ComputerSetupRpcs` (docs/setup.md). Transport-free. */
export const ComputerSetupHandlersLive = ComputerSetupRpcs.toLayer(
  Effect.gen(function* () {
    const installer = yield* SetupInstaller
    return {
      "computerSetup.watch": () => installer.watch,
      "computerSetup.install": (choices) => installer.install(choices),
      "computerSetup.signIn": ({ agent }) =>
        Effect.mapError(installer.signIn(agent), (error) => toApiError(error, "values")),
      "computerSetup.stopInstall": () => installer.stopInstall,
    }
  }),
)
