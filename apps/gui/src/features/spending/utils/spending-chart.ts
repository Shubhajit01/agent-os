import type { AgentWorkKind, SpendingOverview, SpendingPeriod } from "@agent-os/domain"
import { amountOf, type SpendingMeasure } from "@/lib/spending-amounts.ts"

const WORK_NAMES: Record<AgentWorkKind, string> = {
  TaskAttempt: "Tasks",
  Planning: "Planning",
  RequirementChat: "Requirement chats",
}

/** The parts of each bar, from the bottom up: always all three, so that a color keeps its meaning. */
const CHART_PARTS = [
  "TaskAttempt",
  "Planning",
  "RequirementChat",
] as const satisfies ReadonlyArray<AgentWorkKind>

export const CHART_PART_NAMES = CHART_PARTS.map((work) => WORK_NAMES[work])

/**
 * What each part of the chart used, in the order of `CHART_PART_NAMES`: zero when no agent did such
 * work, nothing when its agents gave no cost.
 */
export const amountsByWork = (
  byWork: SpendingOverview["byWork"],
  measure: SpendingMeasure,
): ReadonlyArray<number | undefined> =>
  CHART_PARTS.map((part) => {
    const spending = byWork.find(({ work }) => work === part)
    return spending === undefined ? 0 : amountOf(spending.total, measure)
  })

/** The first moment of `2026-12-26` where the user is. */
const localDateOf = (isoDate: string) => new Date(`${isoDate}T00:00:00`)

const dateInWords = (isoDate: string, options: Intl.DateTimeFormatOptions) =>
  localDateOf(isoDate).toLocaleDateString("en-US", options)

const DAY_NAMES = {
  name: { weekday: "short", month: "short", day: "numeric" },
  label: { month: "short", day: "numeric" },
} as const

const MONTH_NAMES = {
  name: { month: "long", year: "numeric" },
  label: { month: "short" },
} as const

/** One bar for each day of the period, or for each month of a year. */
export const spendingBarsOf = (
  intervals: SpendingOverview["intervals"],
  period: SpendingPeriod,
  measure: SpendingMeasure,
) => {
  const names = period === "Last12Months" ? MONTH_NAMES : DAY_NAMES
  return intervals.map(({ firstDay, byWork }) => ({
    name: dateInWords(firstDay, names.name),
    label: dateInWords(firstDay, names.label),
    amounts: amountsByWork(byWork, measure),
  }))
}
