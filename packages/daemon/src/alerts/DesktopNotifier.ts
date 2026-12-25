import type { DesktopAlert } from "@agent-os/domain"
import { Context, type Effect, Schema } from "effect"

/** The system command for notifications is missing, or it failed. */
export class DesktopAlertNotShown extends Schema.TaggedError<DesktopAlertNotShown>()(
  "DesktopAlertNotShown",
  { reason: Schema.String },
) {}

/** Shows one OS notification. Port: `osascript` on macOS, `notify-send` on Linux. */
export class DesktopNotifier extends Context.Service<
  DesktopNotifier,
  { readonly show: (alert: DesktopAlert) => Effect.Effect<void, DesktopAlertNotShown> }
>()("@agent-os/daemon/alerts/DesktopNotifier") {}
