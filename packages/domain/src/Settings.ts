import { Schema } from "effect"
import { MergeMode } from "./Review.ts"

/**
 * Whether the daemon shows an OS notification when work is blocked (docs/plans/local-gui.md, D10).
 * `notChosen` until the user picks in Setup or Settings: no alert before a yes.
 */
export const DesktopAlertsChoice = Schema.Literals(["notChosen", "on", "off"])
export type DesktopAlertsChoice = typeof DesktopAlertsChoice.Type

/**
 * Device settings (docs/execution.md, D6; docs/review.md). Each key has its own
 * schema; `agent-os settings set <key> <value>` decodes the value with it. A key that is not set
 * has its default.
 */
export const DeviceSettings = Schema.Struct({
  /** Attempts in flight on this device, over all projects. At least 1. */
  "execution.parallel": Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  /** How long a claim lasts without a heartbeat. */
  "execution.leaseSeconds": Schema.Int.check(Schema.isGreaterThanOrEqualTo(30)),
  /** How often the runner moves the lease on. Less than the lease. */
  "execution.heartbeatSeconds": Schema.Int.check(Schema.isGreaterThanOrEqualTo(5)),
  /** Who merges a mergeable PR: the PullRequestSync (`auto`) or a person in the forge (`manual`). */
  "review.merge": MergeMode,
  /** How often the PullRequestSync checks the PRs of a project with the forge. */
  "review.pollSeconds": Schema.Int.check(Schema.isGreaterThanOrEqualTo(5)),
  /** Desktop alerts for work that is blocked and needs the user. */
  "alerts.desktop": DesktopAlertsChoice,
})
export type DeviceSettings = typeof DeviceSettings.Type

export const SettingKey = Schema.Literals([
  "execution.parallel",
  "execution.leaseSeconds",
  "execution.heartbeatSeconds",
  "review.merge",
  "review.pollSeconds",
  "alerts.desktop",
])
export type SettingKey = typeof SettingKey.Type

export const DEFAULT_SETTINGS: DeviceSettings = {
  "execution.parallel": 2,
  "execution.leaseSeconds": 300,
  "execution.heartbeatSeconds": 60,
  "review.merge": "auto",
  "review.pollSeconds": 30,
  "alerts.desktop": "notChosen",
}
