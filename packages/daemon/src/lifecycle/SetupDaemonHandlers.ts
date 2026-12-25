import { DaemonCoreRpcs, SetupRpcs, toApiError } from "@agent-os/protocol"
import { Effect, Layer } from "effect"
import { GuiSetup, Home } from "../device/index.ts"
import { checkDoctorTools, stopAfterTheReply } from "./DaemonHandlers.ts"
import { Lifecycle } from "./Lifecycle.ts"
import { ToolProbe } from "./ToolProbe.ts"

/** `daemon.shutdown` and `daemon.doctor` of a daemon in setup mode: it has no `daemon.status`. */
const SetupDaemonCoreHandlersLive = DaemonCoreRpcs.omit("daemon.status").toLayer(
  Effect.gen(function* () {
    const lifecycle = yield* Lifecycle
    const probe = yield* ToolProbe
    return {
      "daemon.shutdown": () => stopAfterTheReply(lifecycle),
      "daemon.doctor": () => checkDoctorTools(probe),
    }
  }),
)

/**
 * `setup.status` and `setup.accept` (D7). After the home folder is made, the setup daemon stops
 * once the reply has gone out, and the same process starts the full daemon.
 */
const SetupHandlersLive = SetupRpcs.toLayer(
  Effect.gen(function* () {
    const setup = yield* GuiSetup
    const lifecycle = yield* Lifecycle
    return {
      "setup.status": () => setup.status.pipe(Effect.mapError((e) => toApiError(e, "named"))),
      "setup.accept": () =>
        setup.accept.pipe(
          Effect.tap(() => stopAfterTheReply(lifecycle)),
          Effect.mapError((e) => toApiError(e, "named")),
        ),
    }
  }),
)

/** The handlers of a daemon in setup mode, except the sign-in link (`GuiSignInHandlersLive`). */
export const SetupDaemonHandlersLive = Layer.mergeAll(
  SetupDaemonCoreHandlersLive,
  SetupHandlersLive,
)

/**
 * `setup.status` and `setup.accept` of the full daemon: setup is done, so both answer `Ready`. A GUI
 * tab asks `setup.status` first, so the same page works on a setup daemon and on a full daemon.
 */
export const SetupFinishedHandlersLive = SetupRpcs.toLayer(
  Effect.gen(function* () {
    const { root } = yield* Home
    const ready = Effect.succeed({ _tag: "Ready" as const, home: root })
    return { "setup.status": () => ready, "setup.accept": () => ready }
  }),
)
