import type { SpendingOverview, SpendingPeriod } from "@agent-os/domain"
import { DateTime } from "effect"
import type { Accessor } from "solid-js"
import { createSpendingChangeCount } from "@/lib/daemon-changes.ts"
import { createAnswerOnScreen, type DaemonQuestion } from "@/lib/kept-answers.ts"

const timeZoneOfBrowser = () =>
  DateTime.zoneMakeNamedUnsafe(Intl.DateTimeFormat().resolvedOptions().timeZone)

export const spendingOverviewQuestion = (
  period: SpendingPeriod,
): DaemonQuestion<SpendingOverview> => ({
  key: `spending in ${period}`,
  ask: (daemon) => daemon["spending.overview"]({ period, timeZone: timeZoneOfBrowser() }),
})

/** All agent work in `period`. It loads again while agents work. Read it under `Loading`. */
export function createSpendingOverview(
  period: Accessor<SpendingPeriod>,
): Accessor<SpendingOverview> {
  const changeCount = createSpendingChangeCount()
  return createAnswerOnScreen(() => {
    changeCount()
    return spendingOverviewQuestion(period())
  })
}
