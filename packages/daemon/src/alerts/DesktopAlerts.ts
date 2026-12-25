import { Context, type Effect } from "effect"

/**
 * Desktop alerts (docs/plans/local-gui.md, D10). While the daemon runs, each event that blocks
 * work shows an OS notification: a question from an agent, a plan that waits for approval, and a
 * new tool call that waits for an answer. Only when the setting `alerts.desktop` is `on`; it is
 * read at each event, so a change applies at once. A notification that cannot show is logged
 * and never stops the daemon.
 */
export class DesktopAlerts extends Context.Service<
  DesktopAlerts,
  { readonly showAlertsWhileTheDaemonRuns: Effect.Effect<never> }
>()("@agent-os/daemon/alerts/DesktopAlerts") {}
