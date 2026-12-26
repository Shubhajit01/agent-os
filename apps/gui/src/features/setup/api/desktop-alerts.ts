import { Effect } from "effect"
import { type Accessor, createMemo, createSignal } from "solid-js"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

export interface DesktopAlertsSwitch {
  readonly isOn: Accessor<boolean>
  readonly turn: (isOn: boolean) => void
}

/** The saved choice, or on while the user did not choose yet. Read it under `Loading`. */
export function createDesktopAlertsSwitch(): DesktopAlertsSwitch {
  const daemon = useDaemonClient()
  const savedAsOn = createMemo(() =>
    askDaemon(Effect.map(daemon["settings.get"]({}), (saved) => saved["alerts.desktop"] !== "off")),
  )
  const [isOn, setIsOn] = createSignal<boolean>(() => savedAsOn())
  return { isOn, turn: (nowOn) => setIsOn(nowOn) }
}
