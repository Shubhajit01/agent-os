import type { SpendingOverview, SpendingPeriod } from "@agent-os/domain"
import { DateTime } from "effect"
import { type Accessor, createMemo } from "solid-js"
import { createSpendingChangeCount } from "@/lib/daemon-changes.ts"
import { askDaemon, useDaemonClient } from "@/lib/daemon-client.ts"

const timeZoneOfBrowser = () =>
  DateTime.zoneMakeNamedUnsafe(Intl.DateTimeFormat().resolvedOptions().timeZone)

/** All agent work in `period`. It loads again while agents work. Read it under `Loading`. */
export function createSpendingOverview(
  period: Accessor<SpendingPeriod>,
): Accessor<SpendingOverview> {
  const daemon = useDaemonClient()
  const changeCount = createSpendingChangeCount()
  return createMemo(() => {
    changeCount()
    return askDaemon(
      daemon["spending.overview"]({ period: period(), timeZone: timeZoneOfBrowser() }),
    )
  })
}
