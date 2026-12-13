import type { ForgeStatus } from "@agent-os/domain"
import { Context, type Effect, type Redacted } from "effect"
import type {
  DockerUnavailable,
  ForgeAlreadyConnected,
  ForgeAuthFailed,
  ForgeConfigError,
  ForgeNotConnected,
  ForgeUnreachable,
  LocalGiteaError,
} from "./Errors.ts"

/** Where the forge is. */
export type ForgeTarget =
  /** Agent OS runs Gitea in Docker on this device and makes the token. */
  | { readonly _tag: "Local" }
  /**
   * A Gitea the user runs. The user gives the URL and a token. The token should have only
   * `write:repository`, `write:issue` and `read:user`; the CLI says so when it asks.
   */
  | {
      readonly _tag: "External"
      readonly url: string
      readonly token: Redacted.Redacted<string>
    }

export type ForgeSetupError =
  | ForgeAlreadyConnected
  | DockerUnavailable
  | LocalGiteaError
  | ForgeUnreachable
  | ForgeAuthFailed
  | ForgeConfigError

/**
 * Journey step 3: `agent-os forge setup`, `forge status`, `forge disconnect`.
 * Use case over `ForgeConfig`, `ForgeProbe`, `LocalGitea` and `ToolProbe`.
 * It saves a connection only after a check passes (reachable and authenticated).
 */
export class ForgeSetup extends Context.Service<
  ForgeSetup,
  {
    /**
     * Local: ToolProbe.find docker, LocalGitea.start, reuse the saved token if it still works,
     * else LocalGitea.issueToken, ForgeProbe.check, ForgeConfig.save.
     * External: ForgeProbe.check with the given token, then ForgeConfig.save.
     * Calling it again with the same target is safe: it checks again and returns the status.
     * A different target while connected fails with `ForgeAlreadyConnected`.
     */
    readonly setup: (input: {
      readonly provider: "gitea"
      readonly target: ForgeTarget
    }) => Effect.Effect<ForgeStatus, ForgeSetupError>
    /**
     * ForgeConfig.get, LocalGitea.state in local mode, ForgeProbe.check.
     * Read-only: it never starts the container.
     */
    readonly status: Effect.Effect<ForgeStatus, ForgeNotConnected | ForgeConfigError>
    /**
     * ForgeConfig.remove (token too). With `stopLocal`, also LocalGitea.stop.
     * Never deletes the Gitea data or the container.
     */
    readonly disconnect: (input: {
      readonly stopLocal: boolean
    }) => Effect.Effect<
      void,
      ForgeNotConnected | ForgeConfigError | DockerUnavailable | LocalGiteaError
    >
  }
>()("@agent-os/daemon/forge/ForgeSetup") {}
