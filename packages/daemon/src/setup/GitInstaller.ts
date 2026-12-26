import type { SetupWork } from "@agent-os/domain"
import { Context, type Effect, Schema, type Stream } from "effect"

/** git is still missing after the install. `reason` is for the user. */
export class GitNotInstalled extends Schema.TaggedError<GitNotInstalled>()("GitNotInstalled", {
  reason: Schema.String,
}) {}

/**
 * Installs git after the user's yes. On macOS, `xcode-select --install` opens Apple's own window
 * for the command line tools, and the user finishes it there: no password for Agent OS. On Linux
 * the package manager needs admin rights, which Agent OS never asks for, so `canInstall` is false.
 */
export class GitInstaller extends Context.Service<
  GitInstaller,
  {
    readonly canInstall: boolean
    readonly isInstalled: Effect.Effect<boolean>
    /** What the install does now. The stream ends when git runs. */
    readonly install: Stream.Stream<SetupWork, GitNotInstalled>
  }
>()("@agent-os/daemon/setup/GitInstaller") {}
