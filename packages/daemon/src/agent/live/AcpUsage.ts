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
}

export const NOTHING_REPORTED: ReportedUsage = {
  tokensOfCalls: NO_USAGE,
  tokensOfRunningTotal: NO_USAGE,
  tokensByModelOfCalls: {},
  tokensByModelOfRunningTotal: {},
}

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
          tokensOfRunningTotal: tokensOf(cumulativeUsage),
          tokensByModelOfRunningTotal: tokensByModelOf(cumulativeUsage.models),
        }
      : {}),
    ...(costWentUp ? { cost: { amount: cost.amount, currency: cost.currency } } : {}),
  }
}

const runningTotalIsComplete = ({ tokensOfCalls, tokensOfRunningTotal }: ReportedUsage) =>
  tokensOfRunningTotal.totalTokens >= tokensOfCalls.totalTokens

/**
 * The running total and the calls count the same tokens, so they are never added. The larger one is
 * right: the total also has the subagents, and the calls also have a turn that was stopped.
 */
export const usageSoFar = (reported: ReportedUsage): AgentUsage => ({
  ...(runningTotalIsComplete(reported) ? reported.tokensOfRunningTotal : reported.tokensOfCalls),
  ...(reported.cost === undefined ? {} : { cost: reported.cost }),
})

/**
 * The real name of the model that used the most tokens. A session can use several: the agent may
 * change to another model, and its subagents may have their own. Nothing when the agent names none.
 */
export const modelThatUsedMostTokens = (reported: ReportedUsage): string | undefined => {
  const { tokensByModelOfCalls, tokensByModelOfRunningTotal } = reported
  const agentSplitsItsTotal = Object.keys(tokensByModelOfRunningTotal).length > 0
  const tokensByModel =
    agentSplitsItsTotal && runningTotalIsComplete(reported)
      ? tokensByModelOfRunningTotal
      : tokensByModelOfCalls
  return Object.entries(tokensByModel)
    .sort(([, tokens], [, otherTokens]) => otherTokens - tokens)
    .at(0)?.[0]
}
