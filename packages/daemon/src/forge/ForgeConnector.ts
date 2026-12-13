import type { ForgeStatus } from "@agent-os/domain"
import { Context, type Effect, type Option, type Redacted } from "effect"
import type {
  DockerUnavailable,
  ForgeAlreadyConnected,
  ForgeAuthFailed,
  ForgeConnectionStoreError,
  ForgeNotConnected,
  ForgeUnreachable,
  LocalForgeContainerError,
} from "./Errors.ts"

/** Where the forge is. */
export type ForgeTarget =
  /** Agent OS runs Gitea in a Docker container on this device and makes the token. */
  | { readonly _tag: "Managed" }
  /**
   * A Gitea the user runs. The user gives the URL and a token. The token should have only
   * `write:repository`, `write:issue` and `read:user`; the CLI says so when it asks.
   */
  | {
      readonly _tag: "External"
      readonly url: string
      readonly token: Redacted.Redacted<string>
    }

export type ForgeConnectError =
  | ForgeAlreadyConnected
  | DockerUnavailable
  | LocalForgeContainerError
  | ForgeUnreachable
  | ForgeAuthFailed
  | ForgeConnectionStoreError

/**
 * Journey step 3: `agent-os forge setup`, `forge status`, `forge disconnect`, and the forge
 * step of `daemon start`.
 * Use case over `ForgeConnectionStore`, `ForgeHealthCheck`, `LocalForgeContainer` and `ToolProbe`.
 * It saves a connection only after a check passes (reachable and authenticated).
 */
export class ForgeConnector extends Context.Service<
  ForgeConnector,
  {
    /**
     * Managed: ToolProbe.find docker, LocalForgeContainer.start, reuse the saved token if it still works,
     * else LocalForgeContainer.issueToken, ForgeHealthCheck.check, ForgeConnectionStore.save.
     * External: ForgeHealthCheck.check with the given token, then ForgeConnectionStore.save.
     * Calling it again with the same target is safe: it checks again and returns the status.
     * A different target while connected fails with `ForgeAlreadyConnected`.
     */
    readonly connect: (input: {
      readonly provider: "gitea"
      readonly target: ForgeTarget
    }) => Effect.Effect<ForgeStatus, ForgeConnectError>
    /**
     * ForgeConnectionStore.get, LocalForgeContainer.state in managed mode, ForgeHealthCheck.check.
     * Read-only: it never starts the container.
     */
    readonly status: Effect.Effect<ForgeStatus, ForgeNotConnected | ForgeConnectionStoreError>
    /**
     * Daemon start calls this once, after the platform is ready. The daemon owns the managed
     * Gitea, so the user never runs a separate "forge start" (for example after a reboot).
     * - No forge saved: does nothing.
     * - Managed: LocalForgeContainer.state, then LocalForgeContainer.start if stopped or absent (data is kept),
     *   then ForgeHealthCheck.check.
     * - External: ForgeHealthCheck.check only.
     * Never fails and never blocks the daemon: a problem (Docker down, token refused) is in the
     * returned check, is logged, and `forge status` shows it.
     * Daemon stop does not stop Gitea, so other tools can still use it.
     */
    readonly ensureOnStart: Effect.Effect<Option.Option<ForgeStatus>>
    /**
     * ForgeConnectionStore.remove (token too). In managed mode, also LocalForgeContainer.stop.
     * Never deletes the Gitea data or the container.
     */
    readonly disconnect: Effect.Effect<
      void,
      ForgeNotConnected | ForgeConnectionStoreError | DockerUnavailable | LocalForgeContainerError
    >
  }
>()("@agent-os/daemon/forge/ForgeConnector") {}
