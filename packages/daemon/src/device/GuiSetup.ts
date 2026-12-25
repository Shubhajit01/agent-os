import type { SetupAnswer, SetupStatus } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { GuardError, HomeNotOurs, RealHomeInTests } from "./DeviceGuard.ts"

/**
 * Setup from the GUI (D7). A click on the Setup page is the same yes as the prompt of `agent-os setup`:
 * only a page that signed in with a one-time code can send it, and the page shows the same text
 * as the prompt. Use case over `DeviceGuard` on the user's real home. The `setup.accept`
 * handler then stops the setup daemon. Flow: docs/plans/local-gui.md, "Setup mode".
 */
export class GuiSetup extends Context.Service<
  GuiSetup,
  {
    /**
     * `DeviceGuard.state` as the page shows it: `missing` is `WaitingForConsent`, `foreign` is
     * `HomeNotOurs` with the names in the folder, `ready` is `Ready`.
     */
    readonly status: Effect.Effect<SetupStatus, GuardError>
    /**
     * `DeviceGuard.setup` with consent `via: "gui"` and the answer's `adoptExisting`. Without it,
     * a folder that Agent OS did not make stays as it is (fails with `HomeNotOurs`). Then the
     * status: `Ready`. When the folder is ready already, it only returns `Ready`.
     */
    readonly accept: (
      answer: SetupAnswer,
    ) => Effect.Effect<SetupStatus, HomeNotOurs | RealHomeInTests | GuardError>
  }
>()("@agent-os/daemon/device/GuiSetup") {}
