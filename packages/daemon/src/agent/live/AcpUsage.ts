import { type AgentUsage, NO_USAGE } from "@agent-os/domain"
import type { ModelUsage, SessionUpdate, Usage } from "@agentclientprotocol/sdk/unstable"

type TokensByModel = Readonly<Record<string, number>>

/** What the agent of one ACP session reported about its usage until now. */
export interface ReportedUsage {
  /** The sum of the `token_usage` updates: one for each model call. */
  readonly tokensOfCalls: AgentUsage
  /** The agent's own running total (`usage_update.cumulativeUsage`), if it gives one. */
  readonly tokensOfRunningTotal: AgentUsage
  /** The total tokens of each model by its real name, if the agent names its models. */
  readonly tokensByModelOfCalls: TokensByModel
  readonly tokensByModelOfRunningTotal: TokensByModel
  /** The agent's own running cost (`usage_update.cost`), if it gives one. */
  readonly cost?: AgentUsage["cost"]
  /** The part of the running total, and of its cost, that earlier runs of a resumed session used. */
  readonly runningTotalOfEarlierRuns: AgentUsage
}

export const NOTHING_REPORTED: ReportedUsage = {
  tokensOfCalls: NO_USAGE,
  tokensOfRunningTotal: NO_USAGE,
  tokensByModelOfCalls: {},
  tokensByModelOfRunningTotal: {},
  runningTotalOfEarlierRuns: NO_USAGE,
}

export const nothingReportedSinceResume = (runningTotal: AgentUsage): ReportedUsage => ({
  ...NOTHING_REPORTED,
  runningTotalOfEarlierRuns: runningTotal,
})

export const hasReportedUsage = (reported: ReportedUsage): boolean =>
  reported.tokensOfCalls.totalTokens > 0 ||
  reported.tokensOfRunningTotal.totalTokens > 0 ||
  reported.cost !== undefined

const tokensOf = (usage: Usage): AgentUsage => ({
  totalTokens: usage.totalTokens,
  ...(usage.inputTokens == null ? {} : { inputTokens: usage.inputTokens }),
  ...(usage.outputTokens == null ? {} : { outputTokens: usage.outputTokens }),
  ...(usage.cachedReadTokens == null ? {} : { cachedInputTokens: usage.cachedReadTokens }),
  ...(usage.cachedWriteTokens == null ? {} : { cacheWriteTokens: usage.cachedWriteTokens }),
})

type TokenPart = Exclude<keyof AgentUsage, "totalTokens" | "cost">

const addTokens = (a: AgentUsage, b: AgentUsage): AgentUsage => {
  const sumOf = (field: TokenPart) =>
    a[field] === undefined && b[field] === undefined
      ? {}
      : { [field]: (a[field] ?? 0) + (b[field] ?? 0) }
  return {
    totalTokens: a.totalTokens + b.totalTokens,
    ...sumOf("inputTokens"),
    ...sumOf("outputTokens"),
    ...sumOf("cachedInputTokens"),
    ...sumOf("cacheWriteTokens"),
  }
}

const withTokensOfCall = (
  tokensByModel: TokensByModel,
  model: string | null | undefined,
  tokens: number,
): TokensByModel =>
  model == null
    ? tokensByModel
    : { ...tokensByModel, [model]: (tokensByModel[model] ?? 0) + tokens }

const tokensByModelOf = (models: ReadonlyArray<ModelUsage> | null | undefined): TokensByModel =>
  Object.fromEntries((models ?? []).map(({ model, usage }) => [model, usage.totalTokens]))

/**
 * Claude Code goes on from the total that it saved in its transcript, but starts again from zero
 * when it saved none. The first running total after the resume shows which one happened: without
 * the earlier runs it is about the calls of this run alone.
 */
const earlierRunsInFirstRunningTotal = (
  reported: ReportedUsage,
  firstRunningTotal: AgentUsage,
): AgentUsage => {
  const { runningTotalOfEarlierRuns, tokensOfCalls } = reported
  const tokensNotFromThisRun = firstRunningTotal.totalTokens - tokensOfCalls.totalTokens
  return tokensNotFromThisRun > runningTotalOfEarlierRuns.totalTokens / 2
    ? runningTotalOfEarlierRuns
    : NO_USAGE
}

/**
 * The report with one more ACP update in it, or the same report when the update says nothing about
 * usage. A running total that goes down is not used: an agent that crashes can report 0 at the end.
 */
export const withUsageOfUpdate = (
  reported: ReportedUsage,
  update: SessionUpdate,
): ReportedUsage => {
  if (update.sessionUpdate === "token_usage") {
    const { model, usage } = update
    return {
      ...reported,
      tokensOfCalls: addTokens(reported.tokensOfCalls, tokensOf(usage)),
      tokensByModelOfCalls: withTokensOfCall(
        reported.tokensByModelOfCalls,
        model,
        usage.totalTokens,
      ),
    }
  }
  if (update.sessionUpdate !== "usage_update") return reported
  const { cost, cumulativeUsage } = update
  const tokensWentUp =
    cumulativeUsage != null &&
    cumulativeUsage.totalTokens > reported.tokensOfRunningTotal.totalTokens
  const costWentUp = cost != null && cost.amount >= (reported.cost?.amount ?? 0)
  if (!tokensWentUp && !costWentUp) return reported
  return {
    ...reported,
    ...(tokensWentUp
      ? {
          runningTotalOfEarlierRuns:
            reported.tokensOfRunningTotal.totalTokens === 0
              ? earlierRunsInFirstRunningTotal(reported, tokensOf(cumulativeUsage))
              : reported.runningTotalOfEarlierRuns,
          tokensOfRunningTotal: tokensOf(cumulativeUsage),
          tokensByModelOfRunningTotal: tokensByModelOf(cumulativeUsage.models),
        }
      : {}),
    ...(costWentUp ? { cost: { amount: cost.amount, currency: cost.currency } } : {}),
  }
}

const subtractTokens = (total: AgentUsage, part: AgentUsage): AgentUsage => {
  const rest = (field: TokenPart) =>
    total[field] === undefined
      ? {}
      : { [field]: Math.max(0, (total[field] ?? 0) - (part[field] ?? 0)) }
  return {
    totalTokens: Math.max(0, total.totalTokens - part.totalTokens),
    ...rest("inputTokens"),
    ...rest("outputTokens"),
    ...rest("cachedInputTokens"),
    ...rest("cacheWriteTokens"),
  }
}

const runningTotalOfThisRun = (reported: ReportedUsage): AgentUsage =>
  subtractTokens(reported.tokensOfRunningTotal, reported.runningTotalOfEarlierRuns)

const costOfThisRun = ({ cost, runningTotalOfEarlierRuns }: ReportedUsage): AgentUsage["cost"] =>
  cost === undefined
    ? undefined
    : { ...cost, amount: Math.max(0, cost.amount - (runningTotalOfEarlierRuns.cost?.amount ?? 0)) }

const runningTotalIsComplete = (reported: ReportedUsage) =>
  runningTotalOfThisRun(reported).totalTokens >= reported.tokensOfCalls.totalTokens

/**
 * The running total and the calls count the same tokens, so they are never added. The larger one is
 * right: the total also has the subagents, and the calls also have a turn that was stopped.
 */
export const usageSoFar = (reported: ReportedUsage): AgentUsage => {
  const cost = costOfThisRun(reported)
  return {
    ...(runningTotalIsComplete(reported)
      ? runningTotalOfThisRun(reported)
      : reported.tokensOfCalls),
    ...(cost === undefined ? {} : { cost }),
  }
}

/** The agent's own running total and cost, with the earlier runs of the session. */
export const runningTotalOfSession = (reported: ReportedUsage): AgentUsage => ({
  ...reported.tokensOfRunningTotal,
  ...(reported.cost === undefined ? {} : { cost: reported.cost }),
})

/**
 * The real name of the model that used the most tokens. A session can use several: the agent may
 * change to another model, and its subagents may have their own. Nothing when the agent names none.
 * The split of a resumed session's total also has the models of the earlier runs, so it is not used.
 */
export const modelThatUsedMostTokens = (reported: ReportedUsage): string | undefined => {
  const { tokensByModelOfCalls, tokensByModelOfRunningTotal } = reported
  const agentSplitsItsTotal =
    Object.keys(tokensByModelOfRunningTotal).length > 0 &&
    reported.runningTotalOfEarlierRuns.totalTokens === 0
  const tokensByModel =
    agentSplitsItsTotal && runningTotalIsComplete(reported)
      ? tokensByModelOfRunningTotal
      : tokensByModelOfCalls
  return Object.entries(tokensByModel)
    .sort(([, tokens], [, otherTokens]) => otherTokens - tokens)
    .at(0)?.[0]
}
