import type { Agent } from "@agent-os/domain"

/** The name of the agent the chat uses. `undefined`: no agent yet. */
export const defaultAgentName = (agents: ReadonlyArray<Agent>): string | undefined =>
  agents.find((agent) => agent.isDefault)?.name
