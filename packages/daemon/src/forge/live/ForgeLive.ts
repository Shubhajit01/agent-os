import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { SecretStore, SecretStoreError, SecretStoreLive } from "../../secrets/index.ts"
import { ForgeConnectionStoreSqlite } from "./ForgeConnectionStoreSqlite.ts"
import { ForgeConnectorLive } from "./ForgeConnectorLive.ts"
import { ForgeHealthCheckLive } from "./ForgeHealthCheckLive.ts"
import { GiteaForgeApiLive } from "./GiteaForgeApiLive.ts"
import { GiteaLocalForgeContainerLive } from "./GiteaLocalForgeContainerLive.ts"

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

/** The saved forge connection, with its token in the secret store. Needs `SqlClient`. */
export const ForgeConnectionStoreLive = ForgeConnectionStoreSqlite.pipe(
  Layer.provide(SecretStoreForDaemon),
)

/** The managed forge container (Gitea in Docker), with its health check over `fetch`. */
export const ManagedForgeContainerLive = GiteaLocalForgeContainerLive.pipe(
  Layer.provide(HealthLive),
)

/**
 * The forge services, wired: `ForgeConnector` (slice 2), `ForgeApi` for Gitea (slice 3) and the
 * `ForgeConnectionStore` they share (secrets in the OS secret manager, or files with consent).
 * HTTP goes over `fetch`. Needs `SqlClient` (`StateDatabaseSqlite`) and the platform: Home,
 * DeviceGuard, ToolProbe, FileSystem, Path, ChildProcessSpawner.
 */
export const ForgeLive = Layer.mergeAll(
  ForgeConnectorLive.pipe(Layer.provide(ManagedForgeContainerLive), Layer.provide(HealthLive)),
  GiteaForgeApiLive.pipe(Layer.provide(FetchHttpClient.layer)),
).pipe(Layer.provideMerge(ForgeConnectionStoreLive))
