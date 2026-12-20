import { SettingsRpcs, type TaggedFailure, toApiError } from "@agent-os/protocol"
import { Effect } from "effect"
import { Settings } from "./Settings.ts"

const toSettingsApiError = (error: TaggedFailure) => toApiError(error, "named")

/** Handlers for `SettingsRpcs`: the settings of this device. Transport-free. */
export const SettingsHandlersLive = SettingsRpcs.toLayer(
  Effect.gen(function* () {
    const settings = yield* Settings
    return {
      "settings.get": () => settings.get.pipe(Effect.mapError(toSettingsApiError)),
      "settings.set": ({ key, value }) =>
        settings.set(key, value).pipe(Effect.mapError(toSettingsApiError)),
    }
  }),
)
