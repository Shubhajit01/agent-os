import type { AgentName, SpendingOverview, SpendingTotal } from "@agent-os/domain"

/** Whether there is a cost, and each one came from one of `agents`. */
export const costsAreOnlyOf = (
  byAgent: SpendingOverview["byAgent"],
  agents: ReadonlySet<AgentName>,
): boolean => {
  const withCost = byAgent.filter(({ total }) => total.costs.length > 0)
  return withCost.length > 0 && withCost.every(({ agent }) => agents.has(agent))
}

/** The same work, counted in tokens only: no run is then "without a cost". */
export const withoutCosts = (total: SpendingTotal): SpendingTotal => ({
  ...total,
  costs: [],
  runsWithoutCost: 0,
})
