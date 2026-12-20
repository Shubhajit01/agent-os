import { DeviceSettings, SettingKey } from "@agent-os/domain"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./ApiError.ts"

// Slice 6b: the settings of this device, such as `execution.parallel`.

export const SettingsRpcs = RpcGroup.make(
  /** `agent-os settings`. */
  Rpc.make("settings.get", {
    payload: {},
    success: DeviceSettings,
    error: ApiError,
  }),
  /** `agent-os settings set <key> <value>`: `InvalidSetting` when the value does not decode. */
  Rpc.make("settings.set", {
    payload: { key: SettingKey, value: Schema.String },
    success: DeviceSettings,
    error: ApiError,
  }),
)
