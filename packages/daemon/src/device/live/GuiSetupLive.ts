import type { SetupStatus } from "@agent-os/domain"
import { DateTime, Effect, Layer } from "effect"
import { DeviceGuard, type GuardState } from "../DeviceGuard.ts"
import { GuiSetup } from "../GuiSetup.ts"
import { Home } from "../Home.ts"

/**
 * `GuiSetup` over `DeviceGuard`. The `Home` here is the user's real one; the setup daemon's
 * socket and lock use their own.
 */
export const GuiSetupLive = Layer.effect(
  GuiSetup,
  Effect.gen(function* () {
    const guard = yield* DeviceGuard
    const { root: home } = yield* Home

    const statusOfGuardState = (state: GuardState): SetupStatus => {
      if (state === "ready") return { _tag: "Ready", home }
      if (state === "foreign") return { _tag: "HomeNotOurs", home }
      return { _tag: "WaitingForConsent", home }
    }

    const makeHomeWithConsentFromGui = Effect.gen(function* () {
      const at = yield* DateTime.now
      yield* guard.setup({ via: "gui", at, adoptExisting: false })
    })

    return GuiSetup.of({
      status: Effect.map(guard.state, statusOfGuardState),
      accept: Effect.gen(function* () {
        yield* makeHomeWithConsentFromGui
        return statusOfGuardState(yield* guard.state)
      }),
    })
  }),
)
