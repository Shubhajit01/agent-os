import type { Agent, ForgeStatus } from "@agent-os/domain"
import type { DaemonStatus, ToolCheck } from "@agent-os/protocol"
import { Effect } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { useDaemonChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, type DaemonClient, useDaemonClient } from "@/lib/daemon-client.ts"

/** What the Setup page shows. `forge` is `undefined` when no forge is connected. */
export interface SetupOverview {
  readonly daemon: DaemonStatus
  readonly tools: ReadonlyArray<ToolCheck>
  readonly forge: ForgeStatus | undefined
  readonly agents: ReadonlyArray<Agent>
}

const loadSetupOverview = (daemon: DaemonClient) =>
  Effect.all(
    {
      daemon: daemon["daemon.status"](),
      tools: daemon["daemon.doctor"](),
      forge: daemon["forge.status"]().pipe(
        Effect.catchIf(
          (error) => error._tag === "ApiError" && error.code === "ForgeNotConnected",
          () => Effect.succeed(undefined),
        ),
      ),
      agents: daemon["agent.list"](),
    },
    { concurrency: "unbounded" },
  )

/**
 * The Setup page's data. It loads again after each event of `daemon.watch`, and after the page's
 * own changes (`reloadCount`), which send no event. Read it under `Loading`.
 */
export function createSetupOverview(reloadCount: Accessor<number>): Accessor<SetupOverview> {
  const daemon = useDaemonClient()
  const changeCount = useDaemonChangeCount()
  return createMemo(() => {
    changeCount()
    reloadCount()
    return askDaemon(loadSetupOverview(daemon))
  })
}
