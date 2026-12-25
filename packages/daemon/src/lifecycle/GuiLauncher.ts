import { Context, type Effect, type Redacted, Schema } from "effect"
import type {
  GuardError,
  HomeNotOurs,
  HomeNotSetUp,
  SetupDaemonFolderNotPrivate,
} from "../device/index.ts"
import type { DaemonStartFailed } from "./DaemonProcess.ts"

/** The daemon answered, but it gave no sign-in link. */
export class SignInLinkNotCreated extends Schema.TaggedError<SignInLinkNotCreated>()(
  "SignInLinkNotCreated",
  { reason: Schema.String },
) {
  override get message() {
    return `The daemon gave no sign-in link: ${this.reason}`
  }
}

/** What `agent-os open` did. */
export type GuiOpened =
  | { readonly _tag: "OpenedInBrowser" }
  /** No browser opened: the user opens the link by hand. It works once, for a short time. */
  | {
      readonly _tag: "BrowserNotOpened"
      readonly reason: string
      readonly signInLink: Redacted.Redacted<string>
    }

/**
 * `agent-os open` (docs/plans/local-gui.md, D1 and D7). With a home folder it starts the daemon;
 * with none (or one that is not ours) it starts the setup daemon, which writes nothing before
 * the user says yes in the GUI. Then it asks that daemon for a sign-in link over its Unix socket
 * and opens the link in the browser.
 */
export class GuiLauncher extends Context.Service<
  GuiLauncher,
  {
    readonly openGui: Effect.Effect<
      GuiOpened,
      | DaemonStartFailed
      | HomeNotSetUp
      | HomeNotOurs
      | GuardError
      | SetupDaemonFolderNotPrivate
      | SignInLinkNotCreated
    >
  }
>()("@agent-os/daemon/lifecycle/GuiLauncher") {}
