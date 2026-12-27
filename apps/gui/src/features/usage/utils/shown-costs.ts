import type { AgentName, SpendingOverview, SpendingTotal } from "@agent-os/domain"

/** Whether every cost came from one of `agents`. */
export const everyCostIsOf = (
  byAgent: SpendingOverview["byAgent"],
  agents: ReadonlySet<AgentName>,
): boolean => byAgent.every(({ agent, total }) => total.costs.length === 0 || agents.has(agent))

/** The same work, counted in tokens only: no run is then "without a cost". */
export const withoutCosts = (total: SpendingTotal): SpendingTotal => ({
  ...total,
  costs: [],
  runsWithoutCost: 0,
})
