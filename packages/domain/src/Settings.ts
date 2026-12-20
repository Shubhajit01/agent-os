import { Schema } from "effect"

/**
 * Device settings (docs/plans/task-execution.md, D6). Each key has its own schema with a lower
 * bound; `agent-os settings set <key> <value>` decodes the value with it. A key that is not set
 * has its default.
 */
export const DeviceSettings = Schema.Struct({
  /** Attempts in flight on this device, over all projects. At least 1. */
  "execution.parallel": Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  /** How long a claim lasts without a heartbeat. */
  "execution.leaseSeconds": Schema.Int.check(Schema.isGreaterThanOrEqualTo(30)),
  /** How often the runner moves the lease on. Less than the lease. */
  "execution.heartbeatSeconds": Schema.Int.check(Schema.isGreaterThanOrEqualTo(5)),
})
export type DeviceSettings = typeof DeviceSettings.Type

export const SettingKey = Schema.Literals([
  "execution.parallel",
  "execution.leaseSeconds",
  "execution.heartbeatSeconds",
])
export type SettingKey = typeof SettingKey.Type

export const DEFAULT_SETTINGS: DeviceSettings = {
  "execution.parallel": 2,
  "execution.leaseSeconds": 300,
  "execution.heartbeatSeconds": 60,
}
