import type { SetupStatus } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { GuardError, HomeNotOurs, RealHomeInTests } from "./DeviceGuard.ts"

/**
 * Setup from the GUI (D7). A click on "Set up" is the same yes as the prompt of `agent-os setup`:
 * only a page that signed in with a one-time code can send it, and the page shows the same text
 * as the prompt. Use case over `DeviceGuard` on the user's real home and the setup daemon's
 * `Lifecycle`. Flow: docs/plans/local-gui.md, "Setup mode".
 */
export class GuiSetup extends Context.Service<
  GuiSetup,
  {
    /**
     * `DeviceGuard.state` as the page shows it: `missing` is `WaitingForConsent`, `foreign` is
     * `FolderNotOurs`, `ready` is `Ready`.
     */
    readonly status: Effect.Effect<SetupStatus, GuardError>
    /**
     * 1. `DeviceGuard.setup` with consent `via: "gui"` and `adoptExisting: false`, so a folder
     *    that Agent OS did not make stays as it is (`HomeNotOurs`).
     * 2. `Lifecycle.requestShutdown` of the setup daemon: it stops, and the same process starts
     *    the full daemon, which finds the home folder ready.
     * Returns `Ready`. When the folder is ready already, it only returns `Ready`.
     */
    readonly accept: Effect.Effect<SetupStatus, HomeNotOurs | RealHomeInTests | GuardError>
  }
>()("@agent-os/daemon/device/GuiSetup") {}
