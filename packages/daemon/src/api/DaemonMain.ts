import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { ForgeConnector } from "../forge/ForgeConnector.ts"
import { DeviceGuard } from "../platform/DeviceGuard.ts"
import { DeviceGuardLive } from "../platform/DeviceGuardLive.ts"
import { DeviceIdentity } from "../platform/DeviceIdentity.ts"
import { DeviceIdentityLive } from "../platform/DeviceIdentityLive.ts"
import { Home } from "../platform/Home.ts"
import { HomeLive } from "../platform/HomeLive.ts"
import { IdGeneratorLive } from "../platform/IdGeneratorLive.ts"
import { Lifecycle } from "../platform/Lifecycle.ts"
import { LifecycleLive } from "../platform/LifecycleLive.ts"
import { ToolProbeLive } from "../platform/ToolProbeLive.ts"
import { VERSION } from "../version.ts"
import { DaemonServerUnixSocket } from "./DaemonServerUnixSocket.ts"
import { ForgeLive } from "./ForgeLive.ts"

/**
 * The platform services of slice 1 and the forge services of slice 2, for a given Home.
 * The device guard goes first: nothing else is built (and nothing writes to home)
 * until `ensureReady` passes.
 */
export const PlatformLive = Layer.unwrap(
  Effect.gen(function* () {
    const guard = yield* DeviceGuard
    yield* guard.ensureReady
    const base = Layer.mergeAll(
      DeviceIdentityLive.pipe(Layer.provide(IdGeneratorLive)),
      LifecycleLive,
      ToolProbeLive,
    )
    return ForgeLive.pipe(Layer.provideMerge(base))
  }),
).pipe(Layer.provideMerge(DeviceGuardLive))

/** Runs the server until `daemon.shutdown`, SIGINT or SIGTERM. Needs Home and the Bun services. */
export const serveDaemon = Effect.gen(function* () {
  const home = yield* Home
  const device = yield* DeviceIdentity
  const lifecycle = yield* Lifecycle
  const forge = yield* ForgeConnector
  yield* Effect.logInfo(
    `agent-os daemon ${VERSION} on ${home.socketPath} (${device.name}, ${device.deviceId})`,
  )
  // Start the managed forge container in the background: the daemon never waits for it.
  yield* Effect.forkScoped(forge.ensureOnStart)
  yield* lifecycle.awaitShutdown
  yield* Effect.logInfo("agent-os daemon stopping")
}).pipe(
  Effect.scoped,
  Effect.provide(DaemonServerUnixSocket.pipe(Layer.provideMerge(PlatformLive))),
)

/** `agent-os daemon run`: Home from the environment, real platform. */
export const runDaemon = serveDaemon.pipe(
  Effect.provide(HomeLive),
  Effect.provide(BunServices.layer),
)
