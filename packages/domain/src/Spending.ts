import { DateTime, Order, Schema } from "effect"
import { AgentName } from "./Agent.ts"
import type { AttemptOfTask } from "./AttemptHistory.ts"
import { AgentRunId, ProjectId, RequirementId, TaskId } from "./Ids.ts"
import { ModelInUse } from "./ModelRouting.ts"
import type { AttemptTokenLimit } from "./Settings.ts"
import { RequirementNumber } from "./WorkNumbers.ts"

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
  /** What the agent wrote to its cache, at a higher price. Part of `inputTokens`. */
  cacheWriteTokens: Schema.optionalKey(TokenCount),
  /** Claude Code gives its own estimate; Codex gives none. */
  cost: Schema.optionalKey(Cost),
})
export type AgentUsage = typeof AgentUsage.Type

export const NO_USAGE: AgentUsage = { totalTokens: 0 }

/** The tokens of a session that the agent did not read from its cache. */
export const tokensNotFromCache = (usage: AgentUsage): number =>
  usage.totalTokens - (usage.cachedInputTokens ?? 0)

/** Whether an attempt has used as many tokens as its limit. */
export const attemptTokenLimitIsReached = (limit: AttemptTokenLimit, usage: AgentUsage): boolean =>
  limit !== "noLimit" && tokensNotFromCache(usage) >= limit

/** What an agent session was started for. */
export const AgentWork = Schema.TaggedUnion({
  RequirementChat: { requirement: RequirementId },
  Planning: { requirement: RequirementId },
  TaskAttempt: { requirement: RequirementId, task: TaskId, attempt: Schema.Int },
  /** One reply in the chat with a project. It is about no one requirement. */
  ProjectChat: {},
})
export type AgentWork = typeof AgentWork.Type

export const AgentWorkKind = Schema.Literals([
  "RequirementChat",
  "Planning",
  "TaskAttempt",
  "ProjectChat",
])
export type AgentWorkKind = typeof AgentWorkKind.Type

/** The requirement that the session worked for. */
export const requirementOfWork = (work: AgentWork): RequirementId | undefined =>
  work._tag === "ProjectChat" ? undefined : work.requirement

/** One agent session: one reply in a requirement chat or in the chat of a project, one plan, or one attempt of a task. */
export const AgentRun = Schema.Struct({
  id: AgentRunId,
  project: ProjectId,
  agent: AgentName,
  work: AgentWork,
  startedAt: Schema.DateTimeUtcFromString,
  usage: AgentUsage,
  /**
   * `model` is the real name if the agent gives it, else the value of its model option. Absent
   * for a run from before it was saved.
   */
  modelInUse: Schema.optionalKey(ModelInUse),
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

/** What each kind of agent work used. */
const SpendingByWork = Schema.Array(Schema.Struct({ work: AgentWorkKind, total: SpendingTotal }))

/** What one project's requirements and tasks used, from the first run until now. */
export const ProjectSpending = Schema.Struct({
  /** The chat, the plans and every task attempt of the requirement, and what each kind used. */
  requirements: Schema.Array(
    Schema.Struct({ requirement: RequirementId, total: SpendingTotal, byWork: SpendingByWork }),
  ),
  /**
   * Every attempt of the task, the failed ones too, the first first: what it used, and the model and
   * effort of its newest run.
   */
  tasks: Schema.Array(
    Schema.Struct({
      task: TaskId,
      total: SpendingTotal,
      byAttempt: Schema.Array(
        Schema.Struct({
          attempt: Schema.Int,
          total: SpendingTotal,
          modelInUse: Schema.optionalKey(ModelInUse),
        }),
      ),
    }),
  ),
})
export type ProjectSpending = typeof ProjectSpending.Type

export const SpendingPeriod = Schema.Literals(["Last7Days", "Last30Days", "Last12Months"])
export type SpendingPeriod = typeof SpendingPeriod.Type

/** One bar of the chart: a day, or a month for `Last12Months`. */
export const SpendingInterval = Schema.Struct({
  /** The first day of the interval in the reader's time zone: `2026-12-26`. */
  firstDay: Schema.String,
  total: SpendingTotal,
  byWork: SpendingByWork,
})
export type SpendingInterval = typeof SpendingInterval.Type

/** What the Usage page shows: all agent work on this device in one period. No group is ranked. */
export const SpendingOverview = Schema.Struct({
  total: SpendingTotal,
  /** Part of `total`: the attempts that failed (`failedAttemptsIn`). */
  failedAttempts: SpendingTotal,
  /** The tasks whose pull request was merged in the period. */
  mergedTasks: Schema.Int,
  /** Every day (or month) of the period, oldest first, the ones with no run too. */
  intervals: Schema.Array(SpendingInterval),
  byWork: SpendingByWork,
  byAgent: Schema.Array(Schema.Struct({ agent: AgentName, total: SpendingTotal })),
  /** No `name`: the project was removed from Agent OS, and its spending stays in the totals. */
  byProject: Schema.Array(
    Schema.Struct({
      project: ProjectId,
      name: Schema.optionalKey(Schema.String),
      total: SpendingTotal,
    }),
  ),
  /** Without the requirements of removed projects: they have no name any more. */
  byRequirement: Schema.Array(
    Schema.Struct({
      project: ProjectId,
      requirement: RequirementId,
      number: RequirementNumber,
      name: Schema.String,
      total: SpendingTotal,
    }),
  ),
})
export type SpendingOverview = typeof SpendingOverview.Type

/** The runs of these attempts. */
export const runsOfAttempts = (
  runs: ReadonlyArray<AgentRun>,
  attempts: ReadonlyArray<AttemptOfTask>,
): ReadonlyArray<AgentRun> => {
  const nameOf = ({ task, attempt }: AttemptOfTask) => `${task} ${attempt}`
  const names = new Set(attempts.map(nameOf))
  return runs.filter(({ work }) => work._tag === "TaskAttempt" && names.has(nameOf(work)))
}

/** The groups of `runs` by `keyOf`, in the order of their first run. A run with no key is left out. */
export const groupRunsBy = <K>(
  runs: ReadonlyArray<AgentRun>,
  keyOf: (run: AgentRun) => K | undefined,
): ReadonlyArray<{ readonly key: K; readonly runs: ReadonlyArray<AgentRun> }> => {
  const runsByKey = new Map<K, Array<AgentRun>>()
  for (const run of runs) {
    const key = keyOf(run)
    if (key === undefined) continue
    const group = runsByKey.get(key)
    if (group === undefined) runsByKey.set(key, [run])
    else group.push(run)
  }
  return [...runsByKey].map(([key, group]) => ({ key, runs: group }))
}

/** The groups of `runs` by `keyOf`, each with its total. */
export const spendingBy = <K>(
  runs: ReadonlyArray<AgentRun>,
  keyOf: (run: AgentRun) => K | undefined,
): ReadonlyArray<{ readonly key: K; readonly total: SpendingTotal }> =>
  groupRunsBy(runs, keyOf).map(({ key, runs: group }) => ({ key, total: spendingTotalOf(group) }))

export const spendingByWork = (runs: ReadonlyArray<AgentRun>) =>
  spendingBy(runs, (run) => run.work._tag).map(({ key, total }) => ({ work: key, total }))

const modelInUseOfNewestRun = (runs: ReadonlyArray<AgentRun>): ModelInUse | undefined =>
  runs.reduce((newest, run) =>
    DateTime.isGreaterThan(run.startedAt, newest.startedAt) ? run : newest,
  ).modelInUse

/**
 * What each attempt of a task used, and the model and effort of its newest run, the first attempt
 * first. Runs that are no attempt are left out.
 */
export const spendingByAttempt = (runs: ReadonlyArray<AgentRun>) =>
  groupRunsBy(runs, ({ work }) => (work._tag === "TaskAttempt" ? work.attempt : undefined))
    .map(({ key, runs: runsOfAttempt }) => {
      const modelInUse = modelInUseOfNewestRun(runsOfAttempt)
      return {
        attempt: key,
        total: spendingTotalOf(runsOfAttempt),
        ...(modelInUse === undefined ? {} : { modelInUse }),
      }
    })
    .sort((first, second) => first.attempt - second.attempt)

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
