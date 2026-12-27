import type { ForgeStatus } from "@agent-os/domain"
import { Context, type Effect, type Option, type Redacted } from "effect"
import type {
  ForgeAlreadyConnected,
  ForgeAuthFailed,
  ForgeConnectionStoreError,
  ForgeNotConnected,
  ForgeUnreachable,
  LocalForgeError,
} from "./Errors.ts"

/** Where the forge is. */
export type ForgeTarget =
  /** Agent OS runs Gitea as a local process on this device and makes the token. */
  | { readonly _tag: "Managed" }
  /**
   * A Gitea the user runs. The user gives the URL and a token. The token should have only
   * `write:repository` and `write:user`; the CLI says so when it asks.
   */
  | {
      readonly _tag: "External"
      readonly url: string
      readonly token: Redacted.Redacted<string>
    }

export type ForgeConnectError =
  | ForgeAlreadyConnected
  | LocalForgeError
  | ForgeUnreachable
  | ForgeAuthFailed
  | ForgeConnectionStoreError

/**
 * Journey step 3: `agent-os forge setup`, `forge status`, `forge disconnect`, and the forge
 * step of `daemon start`.
 * Use case over `ForgeConnectionStore`, `ForgeHealthCheck` and `LocalForge`.
 * It saves a connection only after a check passes (reachable and authenticated).
 */
export class ForgeConnector extends Context.Service<
  ForgeConnector,
  {
    /**
     * Managed: LocalForge.start, reuse the saved token if it still works,
     * else LocalForge.issueToken, ForgeHealthCheck.check, ForgeConnectionStore.save.
     * External: ForgeHealthCheck.check with the given token, then ForgeConnectionStore.save.
     * Calling it again with the same target is safe: it checks again and returns the status.
     * A different target while connected fails with `ForgeAlreadyConnected`.
     */
    readonly connect: (input: {
      readonly provider: "gitea"
      readonly target: ForgeTarget
    }) => Effect.Effect<ForgeStatus, ForgeConnectError>
    /**
     * ForgeConnectionStore.get, LocalForge.state in managed mode, ForgeHealthCheck.check.
     * Read-only: it never starts the local Gitea process.
     */
    readonly status: Effect.Effect<ForgeStatus, ForgeNotConnected | ForgeConnectionStoreError>
    /**
     * Starts the forge of the saved connection. Daemon start calls this, and so does the setup when
     * the forge stopped while a tab watches. It never saves a connection, so a forge that the user
     * disconnects during the start stays disconnected. The daemon owns the managed Gitea, so the user never runs a separate "forge start" (for example after a reboot).
     * - No forge saved: does nothing.
     * - Managed: LocalForge.start, which downloads or starts Gitea only when it does not
     *   run (data is kept) and waits until the forge answers, then ForgeHealthCheck.check. When the
     *   start failed, its reason is the `problem` of the returned check.
     * - External: ForgeHealthCheck.check only.
     * Never fails and never blocks the daemon: a problem (process failed, token refused) is in the
     * returned check, is logged, and `forge status` shows it.
     */
    readonly startConnectedForge: Effect.Effect<Option.Option<ForgeStatus>>
    /**
     * ForgeConnectionStore.remove (token too). In managed mode, also LocalForge.stop.
     * Never deletes the Gitea data.
     */
    readonly disconnect: Effect.Effect<
      void,
      ForgeNotConnected | ForgeConnectionStoreError | LocalForgeError
    >
  }
>()("@agent-os/daemon/forge/ForgeConnector") {}
