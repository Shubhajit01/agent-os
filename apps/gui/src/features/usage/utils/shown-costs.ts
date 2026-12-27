import type { AgentName, SpendingOverview, SpendingTotal } from "@agent-os/domain"

/** Whether there is a cost, and each one came from one of `agents`. */
export const costsAreOnlyOf = (
  byAgent: SpendingOverview["byAgent"],
  agents: ReadonlySet<AgentName>,
): boolean => {
  const withCost = byAgent.filter(({ total }) => total.costs.length > 0)
  return withCost.length > 0 && withCost.every(({ agent }) => agents.has(agent))
}

const withoutCosts = (total: SpendingTotal): SpendingTotal => ({
  ...total,
  costs: [],
  runsWithoutCost: 0,
})

/** The numbers at the top of the page, in tokens only: no run is then "without a cost". */
export const withTotalsInTokens = (overview: SpendingOverview): SpendingOverview => ({
  ...overview,
  total: withoutCosts(overview.total),
  failedAttempts: withoutCosts(overview.failedAttempts),
})
