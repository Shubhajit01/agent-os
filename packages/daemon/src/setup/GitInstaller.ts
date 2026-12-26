import type { SetupPartState, SetupWork } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"

/** git is still missing after the install. `reason` is for the user. */
export class GitNotInstalled extends Schema.TaggedError<GitNotInstalled>()("GitNotInstalled", {
  reason: Schema.String,
}) {}

/**
 * Installs git after the user's yes. On macOS, `xcode-select --install` opens Apple's own window
 * for the command line tools, and the user finishes it there: no password for Agent OS. On Linux
 * the package manager needs admin rights, which Agent OS never asks for, so a missing git has
 * `canInstall` false.
 */
export class GitInstaller extends Context.Service<
  GitInstaller,
  {
    readonly state: Effect.Effect<Extract<SetupPartState, { _tag: "Ready" | "Missing" }>>
    /** Ends when git runs. It calls `showWork` with each new thing it does. */
    readonly install: (
      showWork: (work: SetupWork) => Effect.Effect<void>,
    ) => Effect.Effect<void, GitNotInstalled>
  }
>()("@agent-os/daemon/setup/GitInstaller") {}
