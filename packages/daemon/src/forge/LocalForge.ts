import type { LocalForgeState } from "@agent-os/domain"
import { Context, type Effect, type Redacted } from "effect"
import type { LocalForgeError } from "./Errors.ts"

/** Folder inside the Agent OS home where the managed forge lives (`~/.agent-os/forge`). */
export const FORGE_DATA_FOLDER = "forge"

/**
 * The managed local Gitea process that Agent OS runs in `managed` mode.
 *
 * `start` is idempotent: if Gitea is already running, it waits until it answers.
 * `stop` stops the Gitea process without deleting data (`~/.agent-os/forge`).
 * `remove` stops the process and removes the binary and PID file, keeping data unless removed by
 * `Uninstaller`.
 */
export class LocalForge extends Context.Service<
  LocalForge,
  {
    readonly state: Effect.Effect<LocalForgeState, LocalForgeError>
    readonly start: Effect.Effect<{ readonly url: string }, LocalForgeError>
    readonly issueToken: Effect.Effect<
      { readonly user: string; readonly token: Redacted.Redacted<string> },
      LocalForgeError
    >
    readonly stop: Effect.Effect<void, LocalForgeError>
    readonly remove: Effect.Effect<void, LocalForgeError>
  }
>()("@agent-os/daemon/forge/LocalForge") {}
