import { Context, type Effect, type Redacted, Schema } from "effect"

/** The system command that opens a browser is missing, or it failed. */
export class BrowserNotOpened extends Schema.TaggedError<BrowserNotOpened>()("BrowserNotOpened", {
  reason: Schema.String,
}) {}

/**
 * Opens an address in the user's default browser, for `agent-os open`. The address holds a
 * sign-in code, so it never goes on a command line where other users of the device can read it:
 * the opener writes a private page that sends the browser on.
 */
export class BrowserOpener extends Context.Service<
  BrowserOpener,
  {
    readonly openInBrowser: (
      address: Redacted.Redacted<string>,
    ) => Effect.Effect<void, BrowserNotOpened>
  }
>()("@agent-os/daemon/gui/BrowserOpener") {}
