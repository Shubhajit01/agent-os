import { DateTime, Order, Schema } from "effect"
import { AgentName } from "./Agent.ts"
import { AgentRunId, ProjectId, RequirementId, TaskId } from "./Ids.ts"

// What the work of the coding agents costs (docs/spending.md). Every amount comes from the agent
// itself: Agent OS has no price list.

const TokenCount = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** An amount in the agent's own unit: an ISO 4217 code such as `USD`, or a unit such as `credits`. */
export const Cost = Schema.Struct({ amount: Schema.Finite, currency: Schema.NonEmptyString })
export type Cost = typeof Cost.Type

/** What one agent session has used so far, as the agent reports it. */
export const AgentUsage = Schema.Struct({
  /** Input and output. The input includes what the agent read from its cache. */
  totalTokens: TokenCount,
  inputTokens: Schema.optionalKey(TokenCount),
  outputTokens: Schema.optionalKey(TokenCount),
  /** Part of `inputTokens`. */
  cachedInputTokens: Schema.optionalKey(TokenCount),
  /** Claude Code gives its own estimate; Codex gives none. */
  cost: Schema.optionalKey(Cost),
})
export type AgentUsage = typeof AgentUsage.Type

export const NO_USAGE: AgentUsage = { totalTokens: 0 }

/** What an agent session was started for. */
export const AgentWork = Schema.TaggedUnion({
  RequirementChat: { requirement: RequirementId },
  Planning: { requirement: RequirementId },
  TaskAttempt: { requirement: RequirementId, task: TaskId, attempt: Schema.Int },
})
export type AgentWork = typeof AgentWork.Type

export const AgentWorkKind = Schema.Literals(["RequirementChat", "Planning", "TaskAttempt"])
export type AgentWorkKind = typeof AgentWorkKind.Type

/** One agent session: one reply in a requirement chat, one plan, or one attempt of a task. */
export const AgentRun = Schema.Struct({
  id: AgentRunId,
  project: ProjectId,
  agent: AgentName,
  work: AgentWork,
  startedAt: Schema.DateTimeUtcFromString,
  usage: AgentUsage,
})
export type AgentRun = typeof AgentRun.Type

/** What a group of agent runs used together. */
export const SpendingTotal = Schema.Struct({
  runs: Schema.Int,
  /** Runs whose agent gave no cost: `costs` does not include them. */
  runsWithoutCost: Schema.Int,
  tokens: Schema.Int,
  /** One entry for each currency, the largest amount first. Never converted. */
  costs: Schema.Array(Cost),
})
export type SpendingTotal = typeof SpendingTotal.Type

export const NO_SPENDING: SpendingTotal = { runs: 0, runsWithoutCost: 0, tokens: 0, costs: [] }

const largestAmountFirst = Order.mapInput(Order.flip(Order.Number), (cost: Cost) => cost.amount)

export const spendingTotalOf = (runs: ReadonlyArray<AgentRun>): SpendingTotal => {
  const amounts = new Map<string, number>()
  let tokens = 0
  let runsWithoutCost = 0
  for (const { usage } of runs) {
    tokens += usage.totalTokens
    if (usage.cost === undefined) runsWithoutCost += 1
    else {
      const { amount, currency } = usage.cost
      amounts.set(currency, (amounts.get(currency) ?? 0) + amount)
    }
  }
  const costs = [...amounts].map(([currency, amount]) => ({ currency, amount }))
  return { runs: runs.length, runsWithoutCost, tokens, costs: costs.sort(largestAmountFirst) }
}

/** What one project's requirements and tasks used, from the first run until now. */
export const ProjectSpending = Schema.Struct({
  /** The chat, the plans and every task attempt of the requirement. */
  requirements: Schema.Array(Schema.Struct({ requirement: RequirementId, total: SpendingTotal })),
  /** Every attempt of the task, the failed ones too. */
  tasks: Schema.Array(Schema.Struct({ task: TaskId, total: SpendingTotal })),
})
export type ProjectSpending = typeof ProjectSpending.Type

export const SpendingPeriod = Schema.Literals(["Last7Days", "Last30Days", "Last12Months"])
export type SpendingPeriod = typeof SpendingPeriod.Type

/** One bar of the chart: a day, or a month for `Last12Months`. */
export const SpendingInterval = Schema.Struct({
  /** The first day of the interval in the reader's time zone: `2026-12-26`. */
  firstDay: Schema.String,
  total: SpendingTotal,
  byWork: Schema.Array(Schema.Struct({ work: AgentWorkKind, total: SpendingTotal })),
})
export type SpendingInterval = typeof SpendingInterval.Type

/** How many requirements `SpendingOverview.topRequirements` has at most. */
export const MOST_TOP_REQUIREMENTS = 10

/** What the Spending page shows: all agent work on this device in one period. */
export const SpendingOverview = Schema.Struct({
  total: SpendingTotal,
  /** Every day (or month) of the period, oldest first, the ones with no run too. */
  intervals: Schema.Array(SpendingInterval),
  byWork: Schema.Array(Schema.Struct({ work: AgentWorkKind, total: SpendingTotal })),
  byAgent: Schema.Array(Schema.Struct({ agent: AgentName, total: SpendingTotal })),
  /** No `name`: the project was removed from Agent OS, and its spending stays in the totals. */
  byProject: Schema.Array(
    Schema.Struct({
      project: ProjectId,
      name: Schema.optionalKey(Schema.String),
      total: SpendingTotal,
    }),
  ),
  topRequirements: Schema.Array(
    Schema.Struct({
      project: ProjectId,
      requirement: RequirementId,
      name: Schema.String,
      total: SpendingTotal,
    }),
  ),
})
export type SpendingOverview = typeof SpendingOverview.Type

/** The groups of `runs` by `keyOf`, each with its total, the largest first. */
export const spendingBy = <K extends string>(
  runs: ReadonlyArray<AgentRun>,
  keyOf: (run: AgentRun) => K | undefined,
): ReadonlyArray<{ readonly key: K; readonly total: SpendingTotal }> => {
  const runsByKey = new Map<K, Array<AgentRun>>()
  for (const run of runs) {
    const key = keyOf(run)
    if (key === undefined) continue
    const group = runsByKey.get(key)
    if (group === undefined) runsByKey.set(key, [run])
    else group.push(run)
  }
  return [...runsByKey]
    .map(([key, group]) => ({ key, total: spendingTotalOf(group) }))
    .sort((a, b) => largestSpendingFirst(a.total, b.total))
}

/** By the largest cost, then by tokens: agents that give no cost come after the ones that do. */
const largestSpendingFirst = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (total: SpendingTotal) => total.costs[0]?.amount ?? 0),
  Order.mapInput(Order.flip(Order.Number), (total: SpendingTotal) => total.tokens),
)

export const spendingByWork = (runs: ReadonlyArray<AgentRun>) =>
  spendingBy(runs, (run) => run.work._tag).map(({ key, total }) => ({ work: key, total }))

const INTERVALS_OF_PERIOD = {
  Last7Days: { unit: "day", count: 7 },
  Last30Days: { unit: "day", count: 30 },
  Last12Months: { unit: "month", count: 12 },
} as const satisfies Record<SpendingPeriod, { unit: "day" | "month"; count: number }>

/** The first moment of each interval of the period that ends now, oldest first, in `now`'s zone. */
export const intervalStartsOf = (
  period: SpendingPeriod,
  now: DateTime.Zoned,
): ReadonlyArray<DateTime.Zoned> => {
  const { unit, count } = INTERVALS_OF_PERIOD[period]
  const currentInterval = DateTime.startOf(now, unit)
  return Array.from({ length: count }, (_, index) => {
    const intervalsAgo = count - 1 - index
    return DateTime.subtract(
      currentInterval,
      unit === "day" ? { days: intervalsAgo } : { months: intervalsAgo },
    )
  })
}

/** Each run counts in the interval in which it started. */
export const spendingIntervalsOf = (
  runs: ReadonlyArray<AgentRun>,
  intervalStarts: ReadonlyArray<DateTime.Zoned>,
): ReadonlyArray<SpendingInterval> =>
  intervalStarts.map((start, index) => {
    const nextStart = intervalStarts[index + 1]
    const runsOfInterval = runs.filter(
      (run) =>
        DateTime.isGreaterThanOrEqualTo(run.startedAt, start) &&
        (nextStart === undefined || DateTime.isLessThan(run.startedAt, nextStart)),
    )
    return {
      firstDay: DateTime.formatIsoDate(start),
      total: spendingTotalOf(runsOfInterval),
      byWork: spendingByWork(runsOfInterval),
    }
  })
