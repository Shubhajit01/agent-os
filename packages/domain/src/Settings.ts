import { Schema } from "effect"
import { MergeMode } from "./Review.ts"

/**
 * Whether the daemon shows an OS notification when work is blocked (docs/plans/local-gui.md, D10).
 * `notChosen` until the user picks in Setup or Settings: no alert before a yes.
 */
export const DesktopAlertsChoice = Schema.Literals(["notChosen", "on", "off"])
export type DesktopAlertsChoice = typeof DesktopAlertsChoice.Type

/**
 * How long the daemon keeps the lines of its log. The owner's choice (2026-12-26): 30 minutes times
 * the Fibonacci numbers 1, 2, 3, 5, 8, 13 and 21.
 */
export const DaemonLogKeptForMinutes = Schema.Literals([30, 60, 90, 150, 240, 390, 630])
export type DaemonLogKeptForMinutes = typeof DaemonLogKeptForMinutes.Type

/**
 * The most that one attempt of a task may cost, in US dollars as the agent reports it. An attempt
 * that reaches it stops and fails, and its work stays on the branch. `noLimit`: no stop.
 */
export const AttemptSpendLimitUsd = Schema.Union([
  Schema.Literal("noLimit"),
  Schema.Finite.check(Schema.isGreaterThan(0)),
])
export type AttemptSpendLimitUsd = typeof AttemptSpendLimitUsd.Type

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
  /** What one attempt of a task may cost. An agent that gives no cost is not stopped. */
  "execution.attemptSpendLimitUsd": AttemptSpendLimitUsd,
  /** Who merges a mergeable PR: the PullRequestSync (`auto`) or a person in the forge (`manual`). */
  "review.merge": MergeMode,
  /** How often the PullRequestSync checks the PRs of a project with the forge. */
  "review.pollSeconds": Schema.Int.check(Schema.isGreaterThanOrEqualTo(5)),
  /** Desktop alerts for work that is blocked and needs the user. */
  "alerts.desktop": DesktopAlertsChoice,
  /** How long a line stays in the daemon's log (`daemon.log`). */
  "log.keptForMinutes": DaemonLogKeptForMinutes,
})
export type DeviceSettings = typeof DeviceSettings.Type

export const SettingKey = Schema.Literals([
  "execution.parallel",
  "execution.leaseSeconds",
  "execution.heartbeatSeconds",
  "execution.attemptSpendLimitUsd",
  "review.merge",
  "review.pollSeconds",
  "alerts.desktop",
  "log.keptForMinutes",
])
export type SettingKey = typeof SettingKey.Type

export const DEFAULT_SETTINGS: DeviceSettings = {
  "execution.parallel": 2,
  "execution.leaseSeconds": 300,
  "execution.heartbeatSeconds": 60,
  "execution.attemptSpendLimitUsd": 5,
  "review.merge": "auto",
  "review.pollSeconds": 30,
  "alerts.desktop": "notChosen",
  "log.keptForMinutes": 30,
}
