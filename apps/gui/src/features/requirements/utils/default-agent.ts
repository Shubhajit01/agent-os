import { AGENT_PRESETS, type Agent, agentDisplayName } from "@agent-os/domain"

/** The name people know the agent of the chat by, such as "Claude Code". `undefined`: no agent yet. */
export const defaultAgentDisplayName = (agents: ReadonlyArray<Agent>): string | undefined => {
  const agent = agents.find((candidate) => candidate.isDefault)
  return agent === undefined ? undefined : agentDisplayName(agent.name)
}

/** The command that signs the user in to the agent of the chat. `undefined`: Agent OS does not know it. */
export const defaultAgentSignInCommand = (agents: ReadonlyArray<Agent>): string | undefined => {
  const agent = agents.find((candidate) => candidate.isDefault)
  return agent === undefined ? undefined : AGENT_PRESETS[agent.name]?.signInCommand
}
