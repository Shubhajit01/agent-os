import { MOST_HOME_ENTRIES_SHOWN, type SetupAnswer, type SetupStatus } from "@agent-os/domain"
import { DateTime, Effect, FileSystem, Layer } from "effect"
import { DeviceGuard, GuardError, type GuardState } from "../DeviceGuard.ts"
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
    const fs = yield* FileSystem.FileSystem
    const { root: home } = yield* Home

    const homeNotOursWithItsEntries = Effect.gen(function* () {
      const entries = yield* fs
        .readDirectory(home)
        .pipe(Effect.mapError((e) => new GuardError({ reason: e.message })))
      const sortedEntries = [...entries].sort()
      return {
        _tag: "HomeNotOurs",
        home,
        firstEntries: sortedEntries.slice(0, MOST_HOME_ENTRIES_SHOWN),
        entryCount: sortedEntries.length,
      } satisfies SetupStatus
    })

    const statusOfGuardState = (state: GuardState): Effect.Effect<SetupStatus, GuardError> => {
      if (state === "ready") return Effect.succeed({ _tag: "Ready", home })
      if (state === "foreign") return homeNotOursWithItsEntries
      return Effect.succeed({ _tag: "WaitingForConsent", home })
    }

    const currentStatus = Effect.flatMap(guard.state, statusOfGuardState)

    const makeHomeWithConsentFromGui = (answer: SetupAnswer) =>
      Effect.gen(function* () {
        const at = yield* DateTime.now
        yield* guard.setup({ via: "gui", at, adoptExisting: answer.adoptExisting })
      })

    return GuiSetup.of({
      status: currentStatus,
      accept: (answer) => Effect.andThen(makeHomeWithConsentFromGui(answer), currentStatus),
    })
  }),
)
