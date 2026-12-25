import { SetupRpcs } from "@agent-os/protocol"
import { Effect } from "effect"
import { Home } from "../device/index.ts"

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
