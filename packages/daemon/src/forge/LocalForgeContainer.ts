import type { LocalForgeContainerState } from "@agent-os/domain"
import { Context, type Effect, type Redacted } from "effect"
import type { DockerUnavailable, LocalForgeContainerError } from "./Errors.ts"

/** The home folder entry that holds the forge data of every provider: `~/.agent-os/forge`. */
export const FORGE_DATA_FOLDER = "forge"

/**
 * The forge server that Agent OS runs in a Docker container on this device (managed mode).
 * The interface does not name a forge; the Layer does.
 *
 * Rules for every Layer:
 * - port bound to 127.0.0.1 only (never reachable from the network);
 * - data in `~/.agent-os/forge/<provider>` (folder made through DeviceGuard), so it survives
 *   when the container is removed;
 * - no web installer, no sign-up, no SSH (git uses HTTP with the token);
 * - every method is safe to call again: it does only the steps not yet done.
 *
 * Lifecycle: the daemon owns the container. `forge setup` makes it, each `daemon start`
 * starts it if it is stopped (`ForgeConnector.startConnectedForge`), `daemon stop` leaves it
 * running, and `forge disconnect` stops it.
 *
 * Phase 1 Layer (after approval): `GiteaLocalForgeContainerLive`. It runs the `docker` CLI
 * through Effect's ChildProcessSpawner: container `agent-os-gitea`, a pinned `gitea/gitea`
 * rootless image tag run as this user, port 3330, `INSTALL_LOCK=true`, data in
 * `~/.agent-os/forge/gitea`.
 */
export class LocalForgeContainer extends Context.Service<
  LocalForgeContainer,
  {
    readonly state: Effect.Effect<
      LocalForgeContainerState,
      DockerUnavailable | LocalForgeContainerError
    >
    /**
     * Makes the container if absent, starts it if stopped, then waits until the forge answers
     * (`ForgeHealthCheck.check` with no token) or the time limit ends. Returns the URL.
     */
    readonly start: Effect.Effect<
      { readonly url: string },
      DockerUnavailable | LocalForgeContainerError
    >
    /**
     * Inside the container (Gitea: `docker exec ... gitea admin`): makes the admin user `agent-os`
     * if missing (random password, never shown or saved), then makes a new access token with
     * the least scopes Agent OS needs: `write:repository`, `write:user` (`TOKEN_SCOPES`).
     * The token is read from the command's stdout only; it is never in a command argument.
     */
    readonly issueToken: Effect.Effect<
      { readonly user: string; readonly token: Redacted.Redacted<string> },
      DockerUnavailable | LocalForgeContainerError
    >
    /** Stops the container. Keeps the container and its data. Only `forge disconnect` calls it. */
    readonly stop: Effect.Effect<void, DockerUnavailable | LocalForgeContainerError>
    /**
     * Removes the container, running or not. The data folder stays: `start` later makes a new
     * container on it. A missing container is not an error. Only `agent-os uninstall` calls it.
     */
    readonly remove: Effect.Effect<void, DockerUnavailable | LocalForgeContainerError>
  }
>()("@agent-os/daemon/forge/LocalForgeContainer") {}
