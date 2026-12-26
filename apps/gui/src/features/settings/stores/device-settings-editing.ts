import type { DeviceSettings, SettingKey } from "@agent-os/domain"
import { type Accessor, action, createOptimisticStore } from "solid-js"
import type { SettingsChange } from "./settings-change.ts"

export interface DeviceSettingsEditing {
  /** The settings as the page shows them: a chosen value at once, while it is saved. */
  readonly shownSettings: DeviceSettings
  /**
   * Shows `value` at once (an optimistic write), saves it, and loads the page again in the same
   * transition, so the control never shows the old value in between. A failed save shows the
   * saved value again.
   */
  readonly saveSetting: <Key extends SettingKey>(key: Key, value: DeviceSettings[Key]) => void
}

/** The device settings of the Settings page (Running tasks), changed one by one. */
export function createDeviceSettingsEditing(
  savedSettings: Accessor<DeviceSettings>,
  change: SettingsChange,
): DeviceSettingsEditing {
  const [shownSettings, setShownSettings] = createOptimisticStore<DeviceSettings>(() =>
    savedSettings(),
  )
  const saveSetting = action(function* <Key extends SettingKey>(
    key: Key,
    value: DeviceSettings[Key],
  ) {
    setShownSettings((draft) => {
      draft[key] = value
    })
    const isSaved: boolean = yield change.saveSetting(key, value)
    if (isSaved) change.reloadAfterSave()
  })
  return { shownSettings, saveSetting }
}
