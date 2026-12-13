import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { ForgeConnectionStoreLive } from "../forge/ForgeConnectionStoreLive.ts"
import { ForgeConnectorLive } from "../forge/ForgeConnectorLive.ts"
import { ForgeHealthCheckLive } from "../forge/ForgeHealthCheckLive.ts"
import { GiteaLocalForgeContainerLive } from "../forge/GiteaLocalForgeContainerLive.ts"
import { SecretStore, SecretStoreError } from "../platform/SecretStore.ts"
import { SecretStoreLive } from "../platform/SecretStoreLive.ts"

/**
 * When no secret backend can be used (no OS secret manager and no file consent), the daemon
 * still starts: only forge calls fail, and each says what to do. This store refuses every call
 * with that reason.
 */
const unavailableSecretStore = (reason: string) =>
  Layer.succeed(SecretStore, {
    backend: "keychain",
    set: (key) => Effect.fail(new SecretStoreError({ key, reason })),
    get: (key) => Effect.fail(new SecretStoreError({ key, reason })),
    remove: (key) => Effect.fail(new SecretStoreError({ key, reason })),
  })

const SecretStoreForDaemon = SecretStoreLive.pipe(
  Layer.catchTag("SecretStoreUnavailable", (e) => unavailableSecretStore(e.reason)),
)

const HealthLive = ForgeHealthCheckLive.pipe(Layer.provide(FetchHttpClient.layer))

/**
 * The forge services of slice 2, wired: `ForgeConnector` on the connection store (secrets in
 * the OS secret manager, or files with consent), the Gitea health check over `fetch`, and the
 * managed Gitea container. Needs the platform: Home, DeviceGuard, ToolProbe, FileSystem, Path,
 * ChildProcessSpawner.
 */
export const ForgeLive = ForgeConnectorLive.pipe(
  Layer.provide(ForgeConnectionStoreLive.pipe(Layer.provide(SecretStoreForDaemon))),
  Layer.provide(GiteaLocalForgeContainerLive),
  Layer.provide(HealthLive),
)
