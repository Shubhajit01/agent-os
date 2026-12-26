import { type Agent, agentDisplayName } from "@agent-os/domain"

/** The name people know the agent of the chat by, such as "Claude Code". `undefined`: no agent yet. */
export const defaultAgentDisplayName = (agents: ReadonlyArray<Agent>): string | undefined => {
  const agent = agents.find((candidate) => candidate.isDefault)
  return agent === undefined ? undefined : agentDisplayName(agent.name)
}
