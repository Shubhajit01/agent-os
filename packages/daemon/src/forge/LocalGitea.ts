import type { LocalForgeState } from "@agent-os/domain"
import { Context, type Effect, type Redacted } from "effect"
import type { DockerUnavailable, LocalGiteaError } from "./Errors.ts"

/**
 * The Gitea server that Agent OS runs in Docker on this device (local mode).
 *
 * Layer after approval: `LocalGiteaLive`, which runs the `docker` CLI through Effect's
 * ChildProcessSpawner. The container:
 * - name `agent-os-gitea`, a pinned `gitea/gitea` image tag;
 * - port bound to 127.0.0.1 only (never reachable from the network), default 3330;
 * - data in `~/.agent-os/forge/gitea` (made through DeviceGuard), so it survives a remove;
 * - `INSTALL_LOCK=true` (no web installer), SSH off (git uses HTTP with the token),
 *   sign-up off.
 * Every method is safe to call again: it does only the steps not yet done.
 */
export class LocalGitea extends Context.Service<
  LocalGitea,
  {
    readonly state: Effect.Effect<LocalForgeState, DockerUnavailable | LocalGiteaError>
    /**
     * Makes the container if absent, starts it if stopped, then waits until Gitea answers
     * (`ForgeProbe.check` with no token) or the time limit ends. Returns the URL.
     */
    readonly start: Effect.Effect<{ readonly url: string }, DockerUnavailable | LocalGiteaError>
    /**
     * Inside the container (`docker exec ... gitea admin`): makes the admin user `agent-os`
     * if missing (random password, never shown or saved), then makes a new access token with
     * the least scopes Agent OS needs: `write:repository`, `write:issue`, `read:user`.
     * The token is read from the command's stdout only; it is never in a command argument.
     */
    readonly issueToken: Effect.Effect<
      { readonly user: string; readonly token: Redacted.Redacted<string> },
      DockerUnavailable | LocalGiteaError
    >
    /** Stops the container. Keeps the container and its data. */
    readonly stop: Effect.Effect<void, DockerUnavailable | LocalGiteaError>
  }
>()("@agent-os/daemon/forge/LocalGitea") {}
