import type { DeviceSettings, InvalidSetting, SettingKey } from "@agent-os/domain"
import { Context, type Effect } from "effect"
import type { StateError } from "../state/index.ts"

/**
 * Device settings (`agent-os settings`), rows in the Core state. A key that is not set has its
 * value from `DEFAULT_SETTINGS`. Read at each use, so a change applies to the next attempt.
 */
export class Settings extends Context.Service<
  Settings,
  {
    readonly get: Effect.Effect<DeviceSettings, StateError>
    /** Decodes `value` with the key's schema; `heartbeatSeconds` must be less than `leaseSeconds`. */
    readonly set: (
      key: SettingKey,
      value: string,
    ) => Effect.Effect<DeviceSettings, InvalidSetting | StateError>
  }
>()("@agent-os/daemon/settings/Settings") {}
