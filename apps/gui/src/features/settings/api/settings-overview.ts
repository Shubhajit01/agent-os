import type { Agent, DeviceSettings, ForgeStatus } from "@agent-os/domain"
import type { DaemonStatus } from "@agent-os/protocol"
import { Effect } from "effect"
import type { Accessor } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import type { DaemonClient } from "@/lib/daemon-client.ts"
import { forgeStatusOrNone } from "@/lib/forge-status.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"

/** What the Settings page shows. `forge` is `undefined` when no forge is connected. */
export interface SettingsOverview {
  readonly daemon: DaemonStatus
  readonly agents: ReadonlyArray<Agent>
  readonly forge: ForgeStatus | undefined
  readonly settings: DeviceSettings
}

const loadSettingsOverview = (daemon: DaemonClient) =>
  Effect.all(
    {
      daemon: daemon["daemon.status"](),
      agents: daemon["agent.list"](),
      forge: forgeStatusOrNone(daemon),
      settings: daemon["settings.get"]({}),
    },
    { concurrency: "unbounded" },
  )

export const settingsOverviewQuestion: DaemonQuestion<SettingsOverview> = {
  key: "settings",
  ask: loadSettingsOverview,
}

/**
 * The Settings page's data. It loads again after each event of `daemon.watch`, and after the
 * page's own changes (`reloadCount`). Read it under `Loading`.
 */
export function createSettingsOverview(reloadCount: Accessor<number>): Accessor<SettingsOverview> {
  const changeCount = useDaemonChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    reloadCount()
    return settingsOverviewQuestion
  })
}
