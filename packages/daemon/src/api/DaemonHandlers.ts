import { DaemonCoreRpcs } from "@agent-os/protocol"
import { DateTime, Effect } from "effect"
import { DeviceIdentity } from "../platform/DeviceIdentity.ts"
import { Home } from "../platform/Home.ts"
import { Lifecycle } from "../platform/Lifecycle.ts"
import { ToolProbe } from "../platform/ToolProbe.ts"
import { VERSION } from "../version.ts"

/** The tools `agent-os doctor` checks. Only git is required in Phase 1. */
export const DOCTOR_TOOLS = [
  { name: "git", required: true },
  { name: "docker", required: false },
  { name: "claude-agent-acp", required: false },
  { name: "codex-acp", required: false },
] as const

/** Time between the `daemon.shutdown` reply and the stop. */
export const SHUTDOWN_DELAY = "50 millis"

/** Handlers for `daemon.status`, `daemon.shutdown` and `daemon.doctor`. */
export const DaemonHandlersLive = DaemonCoreRpcs.toLayer(
  Effect.gen(function* () {
    const home = yield* Home
    const device = yield* DeviceIdentity
    const lifecycle = yield* Lifecycle
    const probe = yield* ToolProbe
    return {
      "daemon.status": () =>
        Effect.succeed({
          version: VERSION,
          // biome-ignore lint/style/noRestrictedGlobals: Effect has no API for this (own pid)
          pid: process.pid,
          startedAt: DateTime.fromDateUnsafe(lifecycle.startedAt),
          deviceId: device.deviceId,
          deviceName: device.name,
          home: home.root,
        }),
      // Reply first, then stop: if the server stopped inside the handler, the client would see
      // an interrupt in place of the reply. The short delay lets the reply frame go out.
      "daemon.shutdown": () =>
        Effect.forkDetach(
          Effect.sleep(SHUTDOWN_DELAY).pipe(Effect.andThen(lifecycle.requestShutdown)),
        ).pipe(Effect.asVoid),
      "daemon.doctor": () =>
        Effect.forEach(
          DOCTOR_TOOLS,
          (tool) =>
            Effect.map(probe.find(tool.name), (info) => ({
              name: tool.name,
              required: tool.required,
              ...(info.path === undefined ? {} : { path: info.path }),
              ...(info.version === undefined ? {} : { version: info.version }),
            })),
          { concurrency: "unbounded" },
        ),
    }
  }),
)
