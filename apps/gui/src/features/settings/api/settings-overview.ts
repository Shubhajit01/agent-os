import type { Agent, DeviceSettings, ForgeStatus } from "@agent-os/domain"
import type { DaemonStatus, ProjectSummary } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"

/** What the Settings page shows. `forge` is `undefined` when no forge is connected. */
export interface SettingsOverview {
  readonly daemon: DaemonStatus
  readonly agents: ReadonlyArray<Agent>
  readonly forge: ForgeStatus | undefined
  readonly settings: DeviceSettings
  readonly projects: ReadonlyArray<typeof ProjectSummary.Type>
}

const loadSettingsOverview = (daemon: DaemonClient) =>
  Effect.all(
    {
      daemon: daemon["daemon.status"](),
      agents: daemon["agent.list"](),
      forge: daemon["forge.status"]().pipe(
        Effect.catchIf(
          (error) => error._tag === "ApiError" && error.code === "ForgeNotConnected",
          () => Effect.succeed(undefined),
        ),
      ),
      settings: daemon["settings.get"]({}),
      projects: daemon["project.list"](),
    },
    { concurrency: "unbounded" },
  )

/**
 * The Settings page's data. It loads again after each event of `daemon.watch`, and after the
 * page's own changes (`reloadCount`). Read it under `Loading`.
 */
export function createSettingsOverview(reloadCount: Accessor<number>): Accessor<SettingsOverview> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    reloadCount()
    return askDaemon(loadSettingsOverview(daemon))
  })
}
